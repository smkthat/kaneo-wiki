export function activeTocIndex(
	tops: number[],
	readingLine: number,
	atEnd: boolean,
) {
	if (!tops.length) return -1;
	if (atEnd) return tops.length - 1;
	let current = 0;
	for (let i = 0; i < tops.length; i++) {
		if (tops[i] <= readingLine) current = i;
		else break;
	}
	return current;
}
