function parseAgentParts(ua) {
	if (!ua) return { browser: '', device: '' };
	let browser = '';
	if (/Edg\//i.test(ua)) browser = 'Edge';
	else if (/OPR\//i.test(ua)) browser = 'Opera';
	else if (/Firefox\//i.test(ua)) browser = 'Firefox';
	else if (/CriOS|Chrome\//i.test(ua)) browser = 'Chrome';
	else if (/Safari\//i.test(ua)) browser = 'Safari';
	else if (/node|undici/i.test(ua)) browser = 'API';
	let device = '';
	if (/iPhone/i.test(ua)) device = 'iPhone';
	else if (/iPad/i.test(ua)) device = 'iPad';
	else if (/iPod/i.test(ua)) device = 'iPod';
	else if (/Android/i.test(ua)) device = /Mobile/i.test(ua) ? 'Android Phone' : 'Android Tablet';
	else if (/CrOS/i.test(ua)) device = 'Chromebook';
	else if (/Windows/i.test(ua)) device = 'Windows PC';
	else if (/Mac OS X|Macintosh/i.test(ua)) device = 'Mac';
	else if (/Linux/i.test(ua)) device = 'Linux PC';
	return { browser, device };
}

/** Format a User-Agent string as "Browser · Device" without exposing raw strings or IPs. */
export function formatAgent(ua) {
	const { browser, device } = parseAgentParts(ua);
	if (browser && device) return `${browser} · ${device}`;
	return browser || device || (ua ? ua.slice(0, 28) : '');
}

/** Format a User-Agent string as an identity phrase ("Browser on Device") for toasts. */
export function formatIdentity(ua) {
	const { browser, device } = parseAgentParts(ua);
	if (browser && device) return `${browser} on ${device}`;
	return browser || device || (ua ? ua.slice(0, 28) : '');
}
