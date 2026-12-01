import { createHmac, timingSafeEqual } from 'node:crypto';
/** Node adapter for the existing Cloudflare billing primitive's Stripe t/v1 scheme. */
export function verifyBillingSignature(payload: string, header: string, secret: string, nowSeconds: number): boolean {
    const fields = header.split(',').map(p => p.trim().split('='));
    const timestamps = fields.filter(([k]) => k === 't').map(([, v]) => v);
    if (timestamps.length !== 1 || !/^\d{1,12}$/.test(timestamps[0] ?? ''))
        return false;
    const timestamp = Number(timestamps[0]);
    if (Math.abs(nowSeconds - timestamp) > 300)
        return false;
    const expected = createHmac('sha256', secret).update(`${timestamps[0]}.${payload}`).digest();
    return fields.some(([key, value]) => key === 'v1' && /^[0-9a-f]{64}$/.test(value ?? '') && timingSafeEqual(expected, Buffer.from(value, 'hex')));
}
