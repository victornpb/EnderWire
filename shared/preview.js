export const previewLimits = Object.freeze({
	fps: { min: 1, max: 60 },
	width: { min: 320, max: 1920 },
	quality: { min: 1, max: 100 }
});
export const defaultPreviewSettings = Object.freeze({ fps: 30, width: 960, quality: 30 });

export function validatePreviewSettings({ fps, width, quality }) {
	function validate(value, { min, max }, label) {
		if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${label} must be an integer from ${min} to ${max}`);
	}
	validate(fps, previewLimits.fps, 'FPS');
	validate(width, previewLimits.width, 'Preview width');
	validate(quality, previewLimits.quality, 'JPEG quality');
	return { fps, width, quality };
}
