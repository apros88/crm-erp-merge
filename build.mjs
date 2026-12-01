import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { groupRecords } from './contacts.mjs';

function mergeClient(group, serviceKeys) {
  const phones = new Set();
  const emails = new Set();
  const sources = new Set();
  let name;
  let newest = -Infinity;
  let amount = 0;
  for (const record of group) {
    const updatedAt = Date.parse(record.updatedAt);
    if (!Number.isFinite(updatedAt) || !Number.isFinite(record.amount) || typeof record.name !== 'string') {
      throw new Error(`Invalid merge fields in ${record.source} record ${record.id}`);
    }
    if (updatedAt > newest) {
      newest = updatedAt;
      name = record.name;
    }
    amount += record.amount;
    sources.add(record.source.toLowerCase());
    for (const phone of record.phones) if (!serviceKeys.has(`phone:${phone}`)) phones.add(phone);
    for (const email of record.emails) if (!serviceKeys.has(`email:${email}`)) emails.add(email);
  }
  return { name, phones: [...phones].sort(), emails: [...emails].sort(), amount, sources: [...sources].sort() };
}

const MIN_REPORT_AMOUNT = 200;

export function buildResult(input) {
  const { groups, serviceKeys, dropped } = groupRecords(input);
  const merged = groups.map((group) => mergeClient(group, serviceKeys));
  const clients = merged.filter(({ amount }) => amount >= MIN_REPORT_AMOUNT);
  return {
    clients,
    stats: {
      crm_fetched: input.crm.length,
      erp_fetched: input.erp.length,
      records_dropped: dropped.spam + dropped.no_contacts,
      duplicates_merged: groups.reduce((total, group) => total + group.length - 1, 0),
      unique_clients: clients.length,
    },
  };
}

if (import.meta.main) {
  const input = JSON.parse(await readFile(new URL('./.work/input.json', import.meta.url), 'utf8'));
  const result = buildResult(input);
  const publishDir = new URL('./.work/site/', import.meta.url);
  await mkdir(publishDir, { recursive: true });
  await writeFile(new URL('result.json', publishDir), `${JSON.stringify(result, null, 2)}\n`);
  await writeFile(new URL('_headers', publishDir), '/result.json\n  Content-Type: application/json\n');
  console.log(JSON.stringify(result.stats));
}
