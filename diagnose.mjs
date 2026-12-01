import { readFile } from 'node:fs/promises';
import { groupRecords } from './contacts.mjs';

const input = JSON.parse(await readFile(new URL('./.work/input.json', import.meta.url), 'utf8'));
const { groups, diagnostic, dropped } = groupRecords(input);
console.table(diagnostic.map((candidate) => ({
  contact: candidate.value,
  records: candidate.records,
  independent_groups: candidate.independent_groups,
  records_by_group: candidate.profiles.map(({ ids }) => ids.join('+')).join(', '),
  alternative_contacts_by_group: candidate.profiles.map(({ alternatives }) => alternatives.length).join(', '),
  service: candidate.service,
})));

for (const candidate of diagnostic) {
  console.log(`${candidate.value}: ${candidate.service ? 'excluded from graph' : 'retained in graph'}`);
  for (const profile of candidate.profiles) {
    console.log(`  ${profile.ids.join('+')} (${profile.sources.join('/')}) ${profile.names.join(' / ')} | ${profile.alternatives.join(', ') || '–'}`);
  }
}

console.log(JSON.stringify({
  input_records: input.crm.length + input.erp.length,
  unique_clients: groups.length,
  duplicates_merged: groups.reduce((total, group) => total + group.length - 1, 0),
  records_dropped: dropped.spam + dropped.no_contacts,
  dropped,
}, null, 2));
