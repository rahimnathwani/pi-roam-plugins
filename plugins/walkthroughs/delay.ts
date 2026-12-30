// A wait that ends early, and without an error, when it is no longer needed.

export function delay(ms: number, signal: AbortSignal): Promise<undefined> {
	return new Promise((resolve) => {
		if (signal.aborted) return resolve(undefined);
		const done = () => {
			clearTimeout(timer);
			signal.removeEventListener("abort", done);
			resolve(undefined);
		};
		const timer = setTimeout(done, ms);
		signal.addEventListener("abort", done);
	});
}
