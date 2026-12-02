export function supportsBridge(state, actions = []) {
	return state.capabilities?.version === 1 && Array.isArray(state.capabilities.guards) && Array.isArray(state.capabilities.actions) && state.capabilities.guards.includes('equals') && actions.every(action => state.capabilities.actions.includes(action));
}

export function expectValue(path, value) { return { path, value }; }
