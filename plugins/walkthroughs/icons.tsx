// The two icons that Pi's own set lacks, drawn on its 24-unit grid.

export function PlayIcon() {
	return (
		<svg aria-hidden="true" fill="currentColor" height="1em" viewBox="0 0 24 24" width="1em">
			<path d="M8 5.5v13a.75.75 0 0 0 1.15.63l10-6.5a.75.75 0 0 0 0-1.26l-10-6.5A.75.75 0 0 0 8 5.5Z" />
		</svg>
	);
}

export function PauseIcon() {
	return (
		<svg aria-hidden="true" fill="currentColor" height="1em" viewBox="0 0 24 24" width="1em">
			<rect height="14" rx="1" width="4" x="6" y="5" />
			<rect height="14" rx="1" width="4" x="14" y="5" />
		</svg>
	);
}
