// Scan Bluetooth de la balance (navigateur uniquement, API Web Bluetooth Scanning expérimentale).
import { parseMiScaleAdvert } from './miscale.js';

const SERVICE = '0000181b-0000-1000-8000-00805f9b34fb';

export class ScanUnavailableError extends Error {
  constructor() {
    super('Lecture Bluetooth indisponible. Dans Chrome, ouvre chrome://flags/#enable-experimental-web-platform-features, passe-le sur « Enabled » puis relance Chrome.');
    this.name = 'ScanUnavailableError';
  }
}

// filters : par défaut le service 0x181B ; repli possible sur le nom « MIBCS ».
export async function startScaleScan(onReading, { byName = false } = {}) {
  if (!navigator.bluetooth?.requestLEScan) throw new ScanUnavailableError();
  const handler = (event) => {
    const dv = event.serviceData.get(SERVICE);
    if (!dv) return;
    try {
      const reading = parseMiScaleAdvert(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength), new Date());
      onReading({ ...reading, receivedAt: Date.now() });
    } catch { /* annonce partielle : ignorée */ }
  };
  navigator.bluetooth.addEventListener('advertisementreceived', handler);
  const scan = await navigator.bluetooth.requestLEScan({
    filters: byName ? [{ name: 'MIBCS' }] : [{ services: [SERVICE] }],
    keepRepeatedDevices: true,
  });
  return {
    stop() {
      navigator.bluetooth.removeEventListener('advertisementreceived', handler);
      if (scan.active) scan.stop();
    },
  };
}
