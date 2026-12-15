(() => {
  const subjectSelector = 'input[name="subjectbox"], input[aria-label="Subject" i]';
  const toSelector = 'input[aria-label="To recipients" i], input[aria-label="To" i], input[name="to"], textarea[name="to"], [name="to"] input:not([type="hidden"])';
  const recipientFieldSelector = `${toSelector}, input[aria-label$=" recipients" i], input[name="cc"], input[name="bcc"], textarea[name="cc"], textarea[name="bcc"], [name="cc"] input[role="combobox"], [name="bcc"] input[role="combobox"]`;
  const modernChipSelector = ':is([name="to"], [name="cc"], [name="bcc"]) [role="listbox"] [role="option"][data-name]';
  const bodySelector = '[contenteditable="true"][aria-label="Message Body" i], .Ap [contenteditable="true"][g_editable="true"], [contenteditable="true"][role="textbox"][aria-multiline="true"], textarea[aria-label="Message Body" i]';
  const buttonSelector = 'button, [role="button"]';
  const sendLabel = /^Send(?:\s*\([^)]*\))?$/i;
  let active;

  function visible(element) {
    return element?.isConnected && element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility === "visible";
  }

  function field(root, selector) {
    return [...root.querySelectorAll(selector)].find(visible);
  }

  function button(root, label) {
    const candidates = [...root.querySelectorAll(buttonSelector)].filter((element) =>
      visible(element) && !element.disabled && element.getAttribute("aria-disabled") !== "true");
    const matchesLabel = (text) => label.test(text?.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim() ?? "");
    const named = candidates.filter((element) => matchesLabel(element.getAttribute("aria-label")) || matchesLabel(element.textContent));
    const matches = named.length ? named : candidates.filter((element) =>
      matchesLabel(element.getAttribute("data-tooltip")) || matchesLabel(element.getAttribute("title")));
    return matches.length === 1 ? matches[0] : undefined;
  }

  function composeWindows() {
    const windows = [...document.querySelectorAll(subjectSelector)].filter(visible).map((subject) => {
      const dialog = subject.closest('[role="dialog"]');
      if (dialog) return dialog;
      for (let parent = subject.parentElement; parent; parent = parent.parentElement) {
        if (parent.matches('[role="region"], form, .M9') &&
            field(parent, bodySelector) && field(parent, toSelector)) return parent;
      }
    });
    return [...new Set(windows.filter(Boolean))];
  }

  async function waitFor(check, error, timeout = 10000) {
    const deadline = Date.now() + timeout;
    do {
      const value = check();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 100));
    } while (Date.now() < deadline);
    if (error) throw new Error(error);
  }

  function enterText(element, text) {
    element.focus();
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      element.select();
      document.execCommand("insertText", false, text);
      if (element.value !== text) {
        element.value = text;
        element.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
      }
      return;
    }

    // innerText replaces any signature formatting and inserts literal line breaks.
    element.innerText = text;
    element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
  }

  function recipientsIn(dialog) {
    const chips = [...dialog.querySelectorAll('[data-hovercard-id], [email]')].filter((element) => {
      if (!visible(element) || element.closest('input, textarea, [contenteditable="true"], [name="from"]')) return false;
      return element.closest(modernChipSelector) || !element.closest('[role="listbox"], [role="option"], [role="menu"]');
    });
    const values = chips.flatMap((chip) => [chip.getAttribute("data-hovercard-id"), chip.getAttribute("email")]);
    const classic = dialog.querySelectorAll('.vR > input[type="hidden"]:is([name="to"], [name="cc"], [name="bcc"])');
    for (const input of classic) {
      values.push(input.value.match(/<([^<>]+)>\s*$/)?.[1] ?? input.value);
    }
    return [...new Set(values.filter((value) => value?.includes("@")).map((value) => value.trim().toLowerCase()))];
  }

  function recipientMatches(dialog, email) {
    const addresses = recipientsIn(dialog);
    const uncommitted = [...dialog.querySelectorAll(recipientFieldSelector)]
      .some((input) => visible(input) && input.value.trim());
    return !uncommitted && addresses.length === 1 && addresses[0] === email.toLowerCase();
  }

  async function setRecipient(dialog, to, subject, email) {
    enterText(to, email);
    if (to.value === email && !recipientsIn(dialog).length) {
      // Gmail's contact picker can require Enter to turn typed text into a recipient.
      to.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true
      }));
      await waitFor(() => recipientMatches(dialog, email), undefined, 500);
    }
    subject.click();
    subject.focus();
    await waitFor(() => recipientMatches(dialog, email),
      "Gmail did not accept the address as a recipient. Review and close the draft before resuming.");
  }

  function checkMailbox(job) {
    if (location.pathname !== job.mailbox) throw new Error("The Gmail account or page changed.");
  }

  function messageText(body) {
    return body.value ?? body.innerText;
  }

  function confirmSend(dialog, send, manual) {
    const noticeSelector = '[role="alert"], [role="status"], [aria-live], .bAq';
    const sentText = /^Message sent[.!]?$/i;
    function sentNotice(node) {
      const element = node.parentElement;
      return sentText.test(node.textContent.trim()) && element?.closest(noticeSelector) && visible(element);
    }

    function noticeNodes(root) {
      if (root.nodeType === Node.TEXT_NODE) return sentNotice(root) ? [root] : [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const matches = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (sentNotice(node)) matches.push(node);
      }
      return matches;
    }

    const previous = new Set([...document.querySelectorAll(noticeSelector)].flatMap(noticeNodes));
    return new Promise((resolve, reject) => {
      let freshNotice = false;
      let sendClicked = false;
      let recipientChanged = false;
      let ready;
      let timer;
      const observer = new MutationObserver((records) => {
        const draft = dialog.querySelector(subjectSelector);
        if (manual && !draft?.isConnected) startTimeout();
        if (manual && !sendClicked) return;
        for (const record of records) {
          const changed = record.type === "childList" ? [...record.addedNodes] : [record.target];
          if (changed.some((node) => noticeNodes(node).some((notice) => !previous.has(notice)))) freshNotice = true;
        }
        if (freshNotice && !visible(draft)) {
          finish(recipientChanged ? new Error("The Gmail draft recipient changed. Check Sent before resuming.") : undefined);
        }
      });

      function startTimeout() {
        timer ??= setTimeout(() => finish(new Error("Gmail did not confirm the send. Check Sent before resuming.")), 12000);
      }

      function watchClick(event) {
        const currentSend = button(dialog, sendLabel);
        if (!event.isTrusted || !currentSend?.contains(event.target)) return;
        sendClicked = true;
        recipientChanged = !recipientMatches(dialog, manual.email);
        startTimeout();
      }

      function finish(error) {
        clearTimeout(timer);
        observer.disconnect();
        dialog.removeEventListener("click", watchClick, true);
        if (error) reject(error);
        else resolve(ready);
      }

      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["style", "class", "hidden"] });
      if (manual) {
        dialog.addEventListener("click", watchClick, true);
        ready = manual.save();
        ready.catch(finish);
        return;
      }

      startTimeout();
      try {
        send.click();
      } catch (error) {
        finish(error);
      }
    });
  }

  async function prepareDraft(job, recipient) {
    checkMailbox(job);
    if (composeWindows().length) throw new Error("Close any open Gmail compose windows before resuming.");
    const compose = await waitFor(() => button(document, /^Compose$/i),
      "Gmail's Compose button was unavailable. Open the inbox and expand Gmail's left menu so Compose is visible.");
    checkMailbox(job);
    if (composeWindows().length) throw new Error("Close any open Gmail compose windows before resuming.");
    compose.click();
    const dialog = await waitFor(() => {
      const windows = composeWindows();
      if (windows.length === 1) return windows[0];
    }, "Gmail did not open a single new compose window.");
    const to = await waitFor(() => field(dialog, toSelector), "Compose opened, but Gmail's To field was unavailable.");
    const subject = field(dialog, subjectSelector);
    const body = await waitFor(() => field(dialog, bodySelector), "Compose opened, but Gmail's message body was unavailable.");
    const rendered = Batch.renderMessage(job, recipient);

    await setRecipient(dialog, to, subject, recipient.email);
    enterText(subject, rendered.subject);
    enterText(body, rendered.body);

    const send = await waitFor(() => button(dialog, sendLabel), "Gmail's Send button was unavailable.");
    function verifyDraft() {
      checkMailbox(job);
      const windows = composeWindows();
      if (windows.length !== 1 || windows[0] !== dialog ||
          [...dialog.querySelectorAll(subjectSelector)].filter(visible).length !== 1 ||
          button(dialog, sendLabel) !== send) {
        throw new Error("The Gmail compose window changed. Review and close the draft before resuming.");
      }
      if (!recipientMatches(dialog, recipient.email)) {
        throw new Error("The Gmail draft recipient changed. Review and close the draft before resuming.");
      }
      if (subject.value !== rendered.subject || !visible(body) || messageText(body) !== rendered.body) {
        throw new Error("The Gmail subject or message could not be verified. Review and close the draft before resuming.");
      }
    }

    verifyDraft();
    return { dialog, send, verifyDraft };
  }

  async function sendMessage(job, recipient) {
    const { dialog, send, verifyDraft } = await prepareDraft(job, recipient);
    if (job.mode === "manual") {
      recipient.status = "Draft ready";
      job.note = `Review the draft for ${recipient.email} and click Send in Gmail.`;
      try {
        await confirmSend(dialog, send, {
          email: recipient.email,
          save: () => chrome.storage.local.set({ job })
        });
      } catch (error) {
        recipient.status = "Unconfirmed";
        throw error;
      }
      recipient.status = "Sent";
      return;
    }

    // A reload after this checkpoint must never retry a possibly sent message.
    recipient.status = "Unconfirmed";
    job.note = "Waiting for Gmail to confirm the send.";
    await chrome.storage.local.set({ job });
    try {
      verifyDraft();
    } catch (error) {
      recipient.status = "Pending";
      throw error;
    }
    await confirmSend(dialog, send);
    recipient.status = "Sent";
  }

  async function run(controller) {
    const { job } = controller;
    const manual = job.mode === "manual";
    const maxPerRun = job.maxPerRun ?? Infinity;
    let sentThisRun = 0;
    try {
      for (const recipient of job.recipients) {
        if (recipient.status !== "Pending") continue;

        const delay = (job.nextAt || 0) - Date.now();
        if (delay > 0 && !controller.pausing) {
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, delay);
            controller.wake = () => { clearTimeout(timer); resolve(); };
          });
          controller.wake = null;
        }
        if (controller.pausing) break;

        job.note = "Opening Gmail Compose…";
        await sendMessage(job, recipient);
        if (manual) break;
        sentThisRun++;
        job.nextAt = Date.now() + Batch.delayMilliseconds(job.delay);
        if (sentThisRun >= maxPerRun) break;
        job.note = job.nextAt > Date.now() ? "Waiting for the delay before the next message." : "";
        await chrome.storage.local.set({ job });
      }
      const pending = job.recipients.some((recipient) => recipient.status === "Pending");
      if (pending) {
        job.state = manual ? "Ready" : "Paused";
        if (sentThisRun >= maxPerRun) {
          job.note = `Per-run limit reached after ${sentThisRun} confirmed ${sentThisRun === 1 ? "send" : "sends"}. Resume to send the next group.`;
        } else {
          job.note = manual ? "Click Prepare next to open the next draft." : "Paused before the next message.";
        }
      } else {
        job.state = "Complete";
        job.note = "Batch finished.";
      }
    } catch (error) {
      job.state = "Paused";
      job.note = error.message;
    } finally {
      try {
        await chrome.storage.local.set({ job });
      } finally {
        active = undefined;
      }
    }
  }

  async function handle(message) {
    if (message.type === "ping") return active?.job.id === message.id;
    if (message.type === "pause") {
      if (active?.job.id !== message.job.id) throw new Error("Gmail disconnected. Refresh the batch status.");
      active.pausing = true;
      active.wake?.();
      return true;
    }

    if (active) throw new Error("A batch is already running in this tab.");
    const job = message.job;
    checkMailbox(job);
    if (composeWindows().length) throw new Error("Close any open Gmail compose windows first.");
    job.state = "Running";
    job.note = "Opening Gmail Compose…";
    const controller = { job, pausing: false };
    active = controller;
    try {
      await chrome.storage.local.set({ job });
    } catch (error) {
      active = undefined;
      throw error;
    }
    void run(controller).catch(console.error);
    return true;
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !["ping", "start", "pause", "resume"].includes(message.type)) return false;
    handle(message).then(
      (value) => respond(message.type === "ping" ? value : { value }),
      (error) => respond({ error: error.message })
    );
    return true;
  });
})();
