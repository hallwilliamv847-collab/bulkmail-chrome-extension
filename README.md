# Gmail Batch Sender

A Chrome extension that sends a reviewed batch through the Compose and Send buttons in the English Gmail web interface. It uses the Gmail account already signed in to the selected tab.

## Install

1. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
2. Click **Load unpacked** and choose the folder that contains `manifest.json`.
3. Reload your signed-in Gmail tab. Click **Gmail Batch Sender** in Chrome's toolbar or Extensions menu to open its side panel.

If the extension is already installed, click **Reload** on its card at `chrome://extensions`, then reload Gmail.

## Send a batch

1. Upload a CSV, enter recipients by hand, or combine both. You can edit the imported rows in the Recipients box. The first entry for a duplicate address is used.
2. Enter the subject and message. Place the cursor where the name should appear and click **First name** to insert `{{First name}}` and enable personalization. If a recipient has no first name, provide a fallback.
3. Choose **Automatic send** or **Manual send in Gmail**, then click **Preview batch**. Select a recipient to review their subject and message.
4. Select the signed-in Gmail tab. Keep that tab and Chrome open while working through the batch.

### Automatic send

Set a fixed delay or a random range in minutes. Decimal inputs are rounded to the nearest second. The delay starts after Gmail confirms each send. Click **Start sending**. To stop before the next message, click **Pause after current message**.

Set **Maximum sends per run** to pause the batch after that many confirmed sends. Click **Resume pending messages** to start another group with the same limit. Leave the field blank to send the full batch.

### Manual send

Click **Prepare first draft**. Review or edit the draft in Gmail and click Gmail's **Send** button yourself. After Gmail confirms it, click **Prepare next** in the side panel for the next recipient. Delay settings apply to automatic sending.

Example CSV:

```csv
Email,Full Name,First Name
alex@example.com,Alex Rivera,
sam@example.com,Samantha Chen,Sam
```

The CSV can use `Name` or `Full Name`. The extension uses the first word from that column when `First Name` is blank. You can edit the imported values in the Recipients box.

For manual entry, type one email address per line. Add the first name and full name as optional comma-separated fields. The extension sends plain text. Include any signature you want in the message template.

### Pausing and reviewing results

- Let the extension finish composing before editing a manual draft. If the extension pauses with a draft still open, review and close it before preparing the next draft or resuming.
- The preview dropdown shows each recipient's status once sending starts. If Gmail does not confirm a send, the extension pauses and marks that recipient **Unconfirmed**. Check Gmail's Sent folder. Resuming sends only pending messages.
- If Chrome closes, the last batch remains available for review. End it and create a new batch from any recipients you still want to contact.
- The current batch and its results are stored locally in Chrome. Starting a new batch replaces those results.
