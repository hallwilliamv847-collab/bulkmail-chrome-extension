const byId = (id) => document.getElementById(id);
const editor = byId("editor");
const manual = byId("recipients");
const subjectInput = byId("subject");
const messageInput = byId("message");
const recipientSelect = byId("preview-recipient");
const tabSelect = byId("gmail-tab");
const personalize = byId("personalize");
const sendMode = byId("send-mode");
const delayMode = byId("delay-mode");
const maxPerRunInput = byId("max-per-run");
const controls = Object.fromEntries(["start", "pause", "resume", "end"].map((key) => [key, byId(key)]));

let preview;
let job;
let gmailTabs = [];
let busy = false;
let pauseRequested = false;
let lastTemplateField;

function feedback(message, error = false) {
  const box = byId("feedback");
  box.hidden = !message;
  box.classList.toggle("error", error);
  box.textContent = message;
  if (error) box.focus();
}

async function command(type, values = {}) {
  const response = await chrome.runtime.sendMessage({ type, ...values });
  if (response.error) throw new Error(response.error);
  if (response.value?.error) throw new Error(response.value.error);
  return response.value;
}

function displayedBatch() {
  return preview || job;
}

function showMessage() {
  const batch = displayedBatch();
  const recipient = batch?.recipients[Number(recipientSelect.value)];
  if (!recipient) return;
  const message = Batch.renderMessage(batch, recipient);
  byId("preview-subject").textContent = message.subject;
  byId("preview-body").textContent = message.body;
}

function render() {
  const locked = job && ["Running", "Paused", "Ready"].includes(job.state);
  const manualJob = job?.mode === "manual";
  editor.hidden = Boolean(locked);
  byId("fields").disabled = Boolean(locked || busy);
  byId("launch").hidden = !preview || locked;
  controls.start.disabled = busy || !tabSelect.value;
  controls.pause.hidden = job?.state !== "Running" || manualJob;
  controls.resume.hidden = !["Paused", "Ready"].includes(job?.state);
  controls.end.hidden = controls.resume.hidden;
  controls.start.textContent = preview?.mode === "manual" ? "Prepare first draft" : "Start sending";
  controls.resume.textContent = manualJob ? "Prepare next" : "Resume pending messages";
  controls.pause.disabled = busy || pauseRequested;
  controls.pause.textContent = pauseRequested ? "Pause requested" : "Pause after current message";
  controls.resume.disabled = busy;
  controls.end.disabled = busy;

  const batch = displayedBatch();
  byId("details").hidden = !batch;
  const progress = byId("progress");
  const note = byId("note");
  note.hidden = true;
  if (!batch) {
    progress.textContent = "Preview the batch to review the messages before sending.";
    return;
  }

  const count = batch.recipients.length;
  if (preview) {
    progress.textContent = `${count} message${count === 1 ? "" : "s"} ready to review.`;
    const duplicates = preview.duplicates
      ? `${preview.duplicates} duplicate address${preview.duplicates === 1 ? "" : "es"} skipped. The first entry for each address is used.`
      : "";
    const limit = preview.maxPerRun !== null ? `Maximum ${preview.maxPerRun} sends per run.` : "";
    note.textContent = [duplicates, limit].filter(Boolean).join(" ");
  } else {
    const sent = batch.recipients.filter((recipient) => recipient.status === "Sent").length;
    const uncertain = batch.recipients.filter((recipient) => recipient.status === "Unconfirmed").length;
    const state = manualJob && batch.state === "Running" ? "Manual send" : batch.state;
    progress.textContent = `${state}. ${sent} of ${count} sent.` + (uncertain ? ` ${uncertain} unconfirmed.` : "");
    note.textContent = batch.note;
  }
  note.hidden = !note.textContent;

  const selected = recipientSelect.value || "0";
  const options = batch.recipients.map((recipient, index) => {
    const status = !preview && job.state === "Ended" && recipient.status === "Pending" ? "Skipped" : recipient.status;
    const name = recipient.fullName || recipient.firstName;
    const label = name ? `${name} · ${recipient.email}` : recipient.email;
    return new Option(preview ? label : `${label} · ${status}`, String(index));
  });
  recipientSelect.replaceChildren(...options);
  recipientSelect.value = Number(selected) < options.length ? selected : "0";
  showMessage();
}

function syncFields() {
  byId("fallback-row").hidden = !personalize.checked;
  const automatic = sendMode.value === "auto";
  const random = delayMode.value === "random";
  byId("delay-settings").hidden = !automatic;
  byId("manual-help").hidden = automatic;
  byId("min").disabled = !automatic;
  maxPerRunInput.disabled = !automatic;
  byId("max-row").hidden = !random;
  byId("max").disabled = !automatic || !random;
  byId("max").required = automatic && random;
  byId("min-label").textContent = random ? "Minimum minutes" : "Minutes";
}

async function loadTabs() {
  const previous = tabSelect.value;
  gmailTabs = await command("tabs");
  tabSelect.replaceChildren(...gmailTabs.map((tab, index) => {
    const label = tab.title || "Gmail";
    const account = tab.mailbox.match(/\/u\/([^/]+)/)?.[1];
    return new Option(`${label} · Tab ${index + 1}${account ? ` · Account ${account}` : ""}`, tab.id);
  }));
  if (!gmailTabs.length) {
    tabSelect.append(new Option("Open Gmail, then refresh", ""));
  } else if (gmailTabs.some((tab) => String(tab.id) === previous)) {
    tabSelect.value = previous;
  } else if (gmailTabs.length > 1) {
    tabSelect.prepend(new Option("Select the Gmail account to send from", ""));
    tabSelect.value = "";
  }
  render();
}

async function action(operation) {
  if (busy) return;
  busy = true;
  feedback("");
  render();
  try {
    await operation();
  } catch (error) {
    feedback(error.message, true);
  } finally {
    busy = false;
    render();
  }
}

async function refreshStatus() {
  await command("status");
  ({ job } = await chrome.storage.local.get("job"));
  if (job?.state !== "Running") pauseRequested = false;
  render();
}

editor.addEventListener("submit", (event) => {
  event.preventDefault();
  void action(async () => {
    const mode = sendMode.value;
    const min = byId("min").valueAsNumber;
    const max = delayMode.value === "random" ? byId("max").valueAsNumber : min;
    const delay = mode === "auto" ? Batch.delayFromMinutes(min, max) : null;
    const maxPerRun = mode === "auto" && maxPerRunInput.value ? maxPerRunInput.valueAsNumber : null;
    preview = Batch.build(Batch.readRecipients(manual.value), subjectInput.value,
      messageInput.value, personalize.checked, byId("fallback").value, delay, mode, maxPerRun);
    recipientSelect.value = "";
    await loadTabs();
    recipientSelect.focus();
  });
});

for (const input of [subjectInput, messageInput]) {
  input.addEventListener("focus", () => { lastTemplateField = input; });
}

byId("insert-first-name").addEventListener("click", () => {
  const input = lastTemplateField || messageInput;
  const start = lastTemplateField ? input.selectionStart : input.value.length;
  const end = lastTemplateField ? input.selectionEnd : start;
  input.setRangeText(Batch.token, start, end, "end");
  personalize.checked = true;
  input.focus();
  input.dispatchEvent(new Event("input", { bubbles: true }));
});

editor.addEventListener("input", (event) => {
  if (event.target === byId("csv")) return;
  preview = undefined;
  syncFields();
  render();
});

byId("csv").addEventListener("change", async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  try {
    await action(async () => {
      const imported = Batch.readRecipients(await file.text());
      if (!imported.length) throw new Error("The CSV contains no recipients.");
      const combined = [...Batch.readRecipients(manual.value), ...imported];
      manual.value = combined.map(Batch.recipientLine).join("\n");
      byId("import-summary").textContent = `Added ${imported.length} from CSV.`;
      preview = undefined;
    });
  } finally {
    event.target.value = "";
  }
});

recipientSelect.addEventListener("change", showMessage);
tabSelect.addEventListener("change", render);
byId("refresh").addEventListener("click", () => void action(loadTabs));
controls.start.addEventListener("click", () => void action(async () => {
  const tab = gmailTabs.find(({ id }) => String(id) === tabSelect.value);
  if (!preview || !tab) throw new Error("Preview the batch and select a Gmail tab first.");
  feedback("Connecting to the selected Gmail tab…");
  await command("start", { tabId: tab.id, mailbox: tab.mailbox, batch: preview });
  preview = undefined;
  await refreshStatus();
  feedback("");
}));
controls.pause.addEventListener("click", () => void action(async () => {
  await command("pause");
  pauseRequested = job?.state === "Running";
  await refreshStatus();
}));
controls.resume.addEventListener("click", () => void action(async () => {
  if (job?.recipients.some((recipient) => recipient.status === "Unconfirmed") &&
      !window.confirm("Check Gmail Sent for any unconfirmed messages. Resume sends only pending messages. Continue?")) return;
  await command("resume");
  await refreshStatus();
}));
controls.end.addEventListener("click", () => void action(async () => {
  if (!window.confirm("End this batch and skip the remaining pending messages?")) return;
  await command("end");
  await refreshStatus();
}));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.job) return;
  job = changes.job.newValue;
  if (job?.state === "Running") preview = undefined;
  else pauseRequested = false;
  render();
});

syncFields();
void action(refreshStatus);
setInterval(() => {
  if (!busy && job?.state === "Running") void refreshStatus().catch((error) => feedback(error.message, true));
}, 5000);
