export const BRIDGE_OFFLINE_MESSAGE = 'Bridge disconnected. Possible causes: Minecraft is not running or crashed, the EnderWire mod is not loaded, or the bridge was stopped. Start Minecraft and run /enderwire start (or /enderwire status) in chat.';
export const BRIDGE_UNAVAILABLE_MESSAGE = 'Bridge unavailable. Possible causes: Minecraft is not running or crashed, the EnderWire mod is not loaded, or the bridge was stopped. Start Minecraft and run /enderwire start (or /enderwire status) in chat.';

export function supportsBridge(state, actions = []) {
	return state.capabilities?.version === 1 && Array.isArray(state.capabilities.guards) && Array.isArray(state.capabilities.actions) && state.capabilities.guards.includes('equals') && actions.every(action => state.capabilities.actions.includes(action));
}

export function expectValue(path, value) { return { path, value }; }
