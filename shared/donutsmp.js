export function isDonutSmp(state) {
	return state?.connected === true && typeof state.serverAddress === 'string' && /^(?:[a-z0-9-]+\.)*donutsmp\.net\.?(?::[0-9]{1,5})?$/i.test(state.serverAddress);
}
