import { isDeepStrictEqual } from 'node:util';

export function createUpdates() {
	const snapshots = new Map();
	return function update(type, value, full = false) {
		const previous = snapshots.get(type);
		snapshots.set(type, value);
		if (full || !previous || previous.session !== value.session) return { [type]: value };

		const set = {};
		const remove = Object.keys(previous).filter(key => !Object.hasOwn(value, key));
		let icons;
		let entries;
		let results;
		for (const [key, next] of Object.entries(value)) {
			const prior = previous[key];
			if (isDeepStrictEqual(prior, next)) continue;
			if (type === 'state' && key === 'icons' && prior) {
				icons = {
					set: Object.fromEntries(Object.entries(next).filter(([id, image]) => prior[id] !== image)),
					remove: Object.keys(prior).filter(id => !Object.hasOwn(next, id))
				};
			} else if (type === 'journal' && key === 'entries' && prior.length && next.length) {
				const start = prior.findIndex(entry => entry.id === next[0].id);
				const end = prior.at(-1).id;
				if (start !== -1 && end <= next.at(-1).id) {
					entries = { drop: start, append: next.filter(entry => entry.id > end) };
				} else set[key] = next;
			} else if (type === 'market' && key === 'results' && previous.id === value.id && prior.length < next.length
				&& prior.every((row, index) => isDeepStrictEqual(row, next[index]))) {
				results = next.slice(prior.length);
			} else set[key] = next;
		}
		if (!Object.keys(set).length && !remove.length && !icons && !entries && !results) return {};
		return { patch: { set, ...(remove.length && { remove }), ...(icons && { icons }), ...(entries && { entries }), ...(results && { results }) } };
	};
}
