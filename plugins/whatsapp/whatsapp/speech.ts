// Voice notes as text, by any server with OpenAI's transcription API: OpenAI, Groq, or one of your own (Speaches,
// LocalAI, whisper.cpp's server).

export interface Speech {
	/** The API's base address, such as `https://api.openai.com/v1`. */
	readonly url: string;
	readonly model: string;
	/** Empty for a server that asks for none. */
	readonly key: string;
}

const TIMEOUT_MS = 2 * 60_000;

export async function transcribe(
	speech: Speech,
	name: string,
	audio: Uint8Array,
	signal?: AbortSignal,
): Promise<string> {
	const form = new FormData();
	form.set("model", speech.model);
	form.set("response_format", "json");
	form.set("file", new Blob([Uint8Array.from(audio)]), name);
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	const response = await fetch(`${speech.url.replace(/\/+$/, "")}/audio/transcriptions`, {
		method: "POST",
		headers: speech.key === "" ? {} : { authorization: `Bearer ${speech.key}` },
		body: form,
		// A redirect would carry the audio somewhere nobody chose.
		redirect: "error",
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	if (!response.ok) {
		await response.body?.cancel();
		throw new Error(`the transcription server answered ${response.status}`);
	}
	const { text } = (await response.json()) as { text?: unknown };
	if (typeof text !== "string") throw new Error("the transcription server sent no text");
	return text.trim();
}
