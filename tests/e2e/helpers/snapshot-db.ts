/** EN: Read the extension's snapshot IndexedDB from an extension page. */

import type { WebDriver } from "selenium-webdriver"

export async function readSnapshotDbStore(driver: WebDriver, store: string): Promise<Record<string, unknown>> {
  const entries = await driver.executeAsyncScript(
    `const done = arguments[arguments.length - 1];
     const name = arguments[0];
     const open = indexedDB.open("bmxt_snapshots");
     open.onupgradeneeded = () => open.transaction.abort();
     open.onerror = () => done({});
     open.onsuccess = () => {
       const db = open.result;
       if (!db.objectStoreNames.contains(name)) { db.close(); done({}); return; }
       const out = {};
       const tx = db.transaction(name, "readonly");
       const cursor = tx.objectStore(name).openCursor();
       cursor.onsuccess = () => {
         const c = cursor.result;
         if (c) { out[c.key] = c.value; c.continue(); }
       };
       tx.oncomplete = () => { db.close(); done(out); };
       tx.onerror = () => { db.close(); done({}); };
     };`,
    store
  )
  return entries as Record<string, unknown>
}

export async function readStoredSnapshots(driver: WebDriver): Promise<Record<string, string>> {
  return (await readSnapshotDbStore(driver, "snapshot_body")) as Record<string, string>
}

export async function readStoredWatchEntries(driver: WebDriver): Promise<{ fileName: string }[]> {
  const store = (await readSnapshotDbStore(driver, "watch")) as { entries?: { entries?: { fileName: string }[] } }
  return store.entries?.entries ?? []
}
