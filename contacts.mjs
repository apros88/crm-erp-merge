export function normalizePhone(value) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return null;
  const compact = String(value).replace(/[\s().-]/gu, '');
  if (!/^\+?[0-9]+$/.test(compact)) return null;
  const digits = compact.replace(/^\+/, '');
  if (/^[78][0-9]{10}$/.test(digits)) return `+7${digits.slice(1)}`;
  if (/^[0-9]{10}$/.test(digits)) return `+7${digits}`;
  return null;
}

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() || null : null;
}

const cleanContacts = (values, normalize) => [...new Set(values.map(normalize).filter(Boolean))];

export function prepareRecords({ crm, erp }) {
  const records = [];
  const dropped = { spam: 0, no_contacts: 0 };
  function add({ source, id, name, phones, emails, amount, updatedAt }) {
    const normalizedPhones = cleanContacts(phones, normalizePhone);
    const normalizedEmails = cleanContacts(emails, normalizeEmail);
    if (normalizedPhones.length + normalizedEmails.length === 0) {
      dropped.no_contacts++;
      return;
    }
    records.push({ source, id, name, phones: normalizedPhones, emails: normalizedEmails, amount, updatedAt });
  }
  for (const item of crm) {
    if (item.status === 'spam') {
      dropped.spam++;
      continue;
    }
    add({ source: 'CRM', id: item.id, name: item.name, phones: [item.phone], emails: [item.email],
      amount: item.amount, updatedAt: item.updated_at });
  }
  for (const item of erp) {
    add({ source: 'ERP', id: item.code, name: item.full_name, phones: item.contacts?.phones ?? [],
      emails: item.contacts?.emails ?? [], amount: item.balance, updatedAt: item.changed });
  }
  return { records, dropped };
}

export function indexContacts(records) {
  const index = new Map();
  records.forEach((record, recordIndex) => {
    for (const [kind, values] of [['phone', record.phones], ['email', record.emails]]) {
      for (const value of values) {
        const key = `${kind}:${value}`;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(recordIndex);
      }
    }
  });
  return index;
}

export function components(size, index, excluded = new Set()) {
  const parent = Array.from({ length: size }, (_, index) => index);
  function root(index) {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  }
  for (const [key, [first, ...others]] of index) {
    if (excluded.has(key)) continue;
    for (const recordIndex of others) parent[root(recordIndex)] = root(first);
  }
  return parent.map((_, index) => root(index));
}

export function analyzeServiceContacts(records, index) {
  const candidates = new Set([...index].filter(([, hits]) => hits.length >= 3).map(([key]) => key));
  const independentRoots = components(records.length, index, candidates);
  const diagnostic = [];
  for (const key of candidates) {
    const hits = index.get(key);
    const groups = new Map();
    for (const hit of hits) {
      const root = independentRoots[hit];
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(records[hit]);
    }
    const separator = key.indexOf(':');
    const kind = key.slice(0, separator);
    const value = key.slice(separator + 1);
    const profiles = [...groups.values()].map((members) => ({
      ids: members.map((member) => member.id),
      names: [...new Set(members.map((member) => member.name).filter(Boolean))],
      sources: [...new Set(members.map((member) => member.source))],
      alternatives: [...new Set(members.flatMap((member) => [
        ...member.phones.filter((phone) => !candidates.has(`phone:${phone}`)),
        ...member.emails.filter((email) => !candidates.has(`email:${email}`)),
      ]))],
    }));
    const nameSets = profiles.map(({ names }) => new Set(names.map((name) => name.toLowerCase().trim())));
    const distinctGroups = nameSets.every((names, index) => names.size > 0 &&
      nameSets.slice(0, index).every((other) => [...names].every((name) => !other.has(name))));
    const service = groups.size >= 3 && distinctGroups && profiles.every(({ alternatives }) => alternatives.length > 0);
    diagnostic.push({ key, kind, value, records: hits.length, independent_groups: groups.size, service, profiles });
  }
  return diagnostic;
}

export function groupRecords(input) {
  const { records, dropped } = prepareRecords(input);
  const index = indexContacts(records);
  const diagnostic = analyzeServiceContacts(records, index);
  const serviceKeys = new Set(diagnostic.filter(({ service }) => service).map(({ key }) => key));
  const roots = components(records.length, index, serviceKeys);
  const groups = new Map();
  records.forEach((record, recordIndex) => {
    const root = roots[recordIndex];
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(record);
  });
  return { groups: [...groups.values()], diagnostic, serviceKeys, dropped };
}
