export function sidebarWidth(preferred: number, available: number) {
	const maximum = Math.max(
		216,
		Math.min(420, available > 0 ? available - 320 : 420),
	);
	return Math.round(
		Math.max(
			216,
			Math.min(maximum, Number.isFinite(preferred) ? preferred : 240),
		),
	);
}
