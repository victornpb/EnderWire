export function decodeFrame(packet) {
	if (!(packet instanceof ArrayBuffer) || packet.byteLength < 5 || packet.byteLength > 8_000_000) throw new Error('Invalid binary frame');
	const size = new DataView(packet).getUint32(0);
	if (size < 2 || size > 65_536 || size + 4 >= packet.byteLength) throw new Error('Invalid frame metadata length');
	const metadata = JSON.parse(new TextDecoder().decode(new Uint8Array(packet, 4, size)));
	if (typeof metadata.session !== 'string' || !metadata.session || !Number.isSafeInteger(metadata.capturedAt) || metadata.capturedAt < 0) throw new Error('Invalid frame metadata');
	if (metadata.screenGeneration !== undefined && (!Number.isSafeInteger(metadata.screenGeneration) || metadata.screenGeneration < 0)) throw new Error('Invalid frame screen generation');
	return { screenGeneration: metadata.screenGeneration, session: metadata.session, capturedAt: metadata.capturedAt, packetBytes: packet.byteLength, jpeg: new Uint8Array(packet, 4 + size) };
}
