const gmailPattern = "https://mail.google.com/mail/*";
let commands = Promise.resolve();

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

async function handle(message) {
  if (message.type === "tabs") {
    const tabs = await chrome.tabs.query({ url: gmailPattern });
    return tabs.map(({ id, title, url }) => ({ id, title, mailbox: new URL(url).pathname }));
  }

  const { job } = await chrome.storage.local.get("job");
  if (message.type === "status") {
    if (job?.state !== "Running") return job;
    const running = await chrome.tabs.sendMessage(job.tabId, { type: "ping", id: job.id }).catch(() => false);
    // Read again after ping. The Gmail tab may have just checkpointed another send.
    const { job: latest } = await chrome.storage.local.get("job");
    if (running || latest?.state !== "Running") return latest;
    latest.state = "Paused";
    for (const recipient of latest.recipients) {
      if (recipient.status === "Draft ready") recipient.status = "Unconfirmed";
    }
    latest.note = "The Gmail page disconnected. Reload it and check Sent for any unconfirmed message before resuming.";
    await chrome.storage.local.set({ job: latest });
    return latest;
  }

  if (message.type === "start") {
    if (job && ["Running", "Paused", "Ready"].includes(job.state)) throw new Error("Finish or end the current batch first.");
    const tab = await chrome.tabs.get(message.tabId);
    const url = new URL(tab.url);
    if (url.origin !== "https://mail.google.com" || url.pathname !== message.mailbox) {
      throw new Error("The selected Gmail tab changed. Refresh the tab list and select it again.");
    }
    const { session = crypto.randomUUID() } = await chrome.storage.session.get("session");
    await chrome.storage.session.set({ session });
    await chrome.tabs.update(tab.id, { active: true });
    return chrome.tabs.sendMessage(tab.id, {
      type: "start",
      job: { ...message.batch, tabId: tab.id, mailbox: url.pathname, id: crypto.randomUUID(), session }
    }).catch(() => { throw new Error("Reload the selected Gmail tab after installing or updating the extension."); });
  }

  if (message.type === "end" && ["Paused", "Ready"].includes(job?.state)) {
    job.state = "Ended";
    job.note = "Batch ended. Pending recipients were skipped.";
    await chrome.storage.local.set({ job });
    return job;
  }

  if (job && ["pause", "resume"].includes(message.type)) {
    const allowedStates = message.type === "pause" ? ["Running"] : ["Paused", "Ready"];
    if (!allowedStates.includes(job.state)) throw new Error(`The batch is currently ${job.state.toLowerCase()}.`);
    const { session } = await chrome.storage.session.get("session");
    if (job.session !== session) {
      throw new Error("This batch belongs to an earlier Chrome session. Review its results and end it before starting a new batch.");
    }
    if (message.type === "resume") await chrome.tabs.update(job.tabId, { active: true });
    return chrome.tabs.sendMessage(job.tabId, { type: message.type, job }).catch(() => {
      throw new Error("The original Gmail tab is unavailable. Reload it if it is still open.");
    });
  }
  throw new Error("This action is unavailable for the current batch.");
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.url !== chrome.runtime.getURL("dashboard.html")) return false;
  const result = commands.then(() => handle(message));
  commands = result.catch(() => {});
  result.then((value) => respond({ value }), (error) => respond({ error: error.message }));
  return true;
});
