(() => {
  const token = "{{First name}}";
  const emailPattern = /^[^\s@,;<>"\\]+@[^\s@,;<>"\\]+\.[^\s@,;<>"\\]+$/;

  function readRows(source) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    let closed = false;
    const input = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

    for (let i = 0; i < input.length; i++) {
      const char = input[i];
      if (quoted) {
        if (char === '"' && input[i + 1] === '"') {
          field += '"';
          i++;
        } else if (char === '"') {
          quoted = false;
          closed = true;
        } else {
          field += char;
        }
      } else if (char === "," || char === "\n") {
        row.push(field.trim());
        if (char === "\n") {
          if (row.some(Boolean)) rows.push(row);
          row = [];
        }
        field = "";
        closed = false;
      } else if (char === '"' && !field.trim() && !closed) {
        field = "";
        quoted = true;
      } else if (char === '"' || (closed && !/\s/.test(char))) {
        throw new Error("Check the quotation marks in your recipient list.");
      } else {
        field += char;
      }
    }
    if (quoted) throw new Error("A quoted field in your recipient list is incomplete.");
    row.push(field.trim());
    if (row.some(Boolean)) rows.push(row);
    return rows;
  }

  function readRecipients(source) {
    const rows = readRows(source);
    if (!rows.length) return [];
    const header = rows[0].map((value) => value.toLowerCase().replace(/[\s_-]/g, ""));
    const emailColumn = header.findIndex((value) => ["email", "emailaddress"].includes(value));
    const firstNameColumn = header.indexOf("firstname");
    const fullNameColumn = header.indexOf("fullname");
    const nameColumn = header.indexOf("name");
    const hasHeader = emailColumn !== -1;
    const data = hasHeader ? rows.slice(1) : rows;

    return data.map((row, index) => {
      const email = row[hasHeader ? emailColumn : 0] ?? "";
      const fullName = hasHeader
        ? row[fullNameColumn] || row[nameColumn] || ""
        : row[2] || "";
      const explicitFirstName = row[hasHeader ? firstNameColumn : 1] || "";
      const firstName = explicitFirstName || fullName.split(/\s+/, 1)[0];
      if (!emailPattern.test(email)) {
        throw new Error(`Recipient row ${index + 1} needs a valid email address.`);
      }
      if (firstName.includes("\n") || fullName.includes("\n")) {
        throw new Error(`Recipient row ${index + 1} needs names on one line.`);
      }
      return { email, firstName, fullName };
    });
  }

  function recipientLine({ email, firstName, fullName }) {
    const fields = [email];
    if (firstName || fullName) fields.push(`"${firstName.replaceAll('"', '""')}"`);
    if (fullName) fields.push(`"${fullName.replaceAll('"', '""')}"`);
    return fields.join(",");
  }

  function delayFromMinutes(min, max) {
    if (![min, max].every((value) => Number.isFinite(value) && value >= 0 && value <= 1440) || max < min) {
      throw new Error("Enter delays from 0 to 1440 minutes, with the maximum at least the minimum.");
    }
    return { min: Math.round(min * 60), max: Math.round(max * 60) };
  }

  function build(recipients, subject, body, personalize, fallback, delay, mode = "auto", maxPerRun = null) {
    if (!subject.trim() || !body.trim()) throw new Error("Enter a subject and message.");
    if (!recipients.length) throw new Error("Add at least one recipient.");
    if (mode === "auto") {
      const { min, max } = delay;
      if (![min, max].every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 86400) || max < min) {
        throw new Error("Enter valid minimum and maximum delays in minutes.");
      }
      if (maxPerRun !== null && (!Number.isSafeInteger(maxPerRun) || maxPerRun < 1)) {
        throw new Error("Enter a whole number of at least 1 for the maximum sends per run.");
      }
    }
    const unique = new Map();
    for (const recipient of recipients) {
      const key = recipient.email.toLowerCase();
      if (!unique.has(key)) unique.set(key, recipient);
    }
    const members = [...unique.values()];
    if (personalize && (subject.includes(token) || body.includes(token)) && !fallback.trim()) {
      const missing = members.find((recipient) => !recipient.firstName);
      if (missing) throw new Error(`Add a first name for ${missing.email} or enter a fallback.`);
    }
    return {
      subject: subject.trim(),
      body: body.replace(/\r\n?/g, "\n"),
      personalize,
      fallback: fallback.trim(),
      delay,
      mode,
      maxPerRun: mode === "auto" ? maxPerRun : null,
      duplicates: recipients.length - members.length,
      recipients: members.map((recipient) => ({ ...recipient, status: "Pending" }))
    };
  }

  function renderMessage(batch, recipient) {
    const fill = (value) => batch.personalize
      ? value.replaceAll(token, () => recipient.firstName || batch.fallback)
      : value;
    return { subject: fill(batch.subject), body: fill(batch.body) };
  }

  function delayMilliseconds({ min, max }) {
    return (min + Math.floor(Math.random() * (max - min + 1))) * 1000;
  }

  globalThis.Batch = { readRecipients, recipientLine, build, renderMessage, delayFromMinutes, delayMilliseconds, token };
})();
