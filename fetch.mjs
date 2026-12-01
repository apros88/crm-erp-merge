import { mkdir, writeFile } from 'node:fs/promises';

const token = process.env.OOOBS_AUTH_TOKEN;
if (!token) throw new Error('Set OOOBS_AUTH_TOKEN before fetching source data');

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function fetchPage(source, page) {
  const url = new URL(`https://test.ooobs.ru/api/v3/${source}`);
  url.searchParams.set('page', String(page));
  for (let attempt = 1; attempt <= 3; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        headers: { 'X-Auth-Token': token },
        signal: AbortSignal.timeout(12_000),
        redirect: 'error',
      });
      if (response.ok) return await response.json();
    } catch (error) {
      if (attempt === 3) throw new Error(`${source} page ${page}: ${error.message}`);
    }
    if (response && response.status < 500 && response.status !== 429) {
      throw new Error(`${source} page ${page}: HTTP ${response.status}`);
    }
    if (attempt === 3) throw new Error(`${source} page ${page}: HTTP ${response.status}`);
    await delay(350 * attempt);
  }
}

async function fetchSource(source) {
  const first = await fetchPage(source, 1);
  if (!Number.isSafeInteger(first.total_pages) || first.total_pages < 1 ||
      !Number.isSafeInteger(first.total) || first.total < 0) {
    throw new Error(`${source}: invalid pagination metadata`);
  }
  const pages = [first];
  const batchSize = 12;
  for (let start = 2; start <= first.total_pages; start += batchSize) {
    const count = Math.min(batchSize, first.total_pages - start + 1);
    const batch = await Promise.all(Array.from({ length: count }, (_, index) => fetchPage(source, start + index)));
    pages.push(...batch);
  }
  const records = pages.flatMap((page, index) => {
    if (page.page !== index + 1 || page.total_pages !== first.total_pages ||
        page.total !== first.total || !Array.isArray(page.items)) {
      throw new Error(`${source}: inconsistent metadata on page ${index + 1}`);
    }
    return page.items;
  });
  if (records.length !== first.total) throw new Error(`${source}: received ${records.length}, expected ${first.total}`);
  console.log(`${source}: ${pages.length} pages, ${records.length} records`);
  return records;
}

const [crm, erp] = await Promise.all([fetchSource('crm'), fetchSource('erp')]);
await mkdir(new URL('./.work/', import.meta.url), { recursive: true });
await writeFile(new URL('./.work/input.json', import.meta.url), JSON.stringify({ crm, erp }));
