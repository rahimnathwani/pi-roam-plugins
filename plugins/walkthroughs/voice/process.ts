// The voice's process (`program.ts`) as Pi's server uses it: started when there is something to say, ended once there
// was nothing for a while, so the model's half a gigabyte is only taken while it is used.
import { type ChildProcess, fork } from "node:child_process";
import type { SpeakReply, SpeakRequest, Speech } from "./protocol.ts";

const IDLE_MS = 2 * 60_000;
/** The longest narration takes a slow computer about as long as it plays, two and a half minutes. */
const LIMIT_MS = 10 * 60_000;

interface Running {
	readonly child: ChildProcess;
	readonly waiting: Map<
		number,
		{ readonly resolve: (speech: Speech) => void; readonly reject: (error: Error) => void }
	>;
}

export class VoiceProcess {
	readonly #program: string;
	readonly #limit: number;
	#running: Running | undefined;
	#idle: NodeJS.Timeout | undefined;
	#requests = 0;

	constructor(program: string, limitMs = LIMIT_MS) {
		this.#program = program;
		this.#limit = limitMs;
	}

	/**
	 * Rejects when the narration can't be said, when the process ends meanwhile, and when `signal` aborts or the time is
	 * up, which end the process: nothing else stops the model. The next narration starts another.
	 */
	async speak(request: Omit<SpeakRequest, "id">, signal: AbortSignal): Promise<Speech> {
		signal.throwIfAborted();
		clearTimeout(this.#idle);
		this.#running ??= this.#start();
		const running = this.#running;
		const id = ++this.#requests;
		const enough = AbortSignal.any([signal, AbortSignal.timeout(this.#limit)]);
		const giveUp = () => {
			running.waiting.get(id)?.reject(enough.reason);
			if (this.#running === running) this.stop();
		};
		enough.addEventListener("abort", giveUp);
		try {
			return await new Promise<Speech>((resolve, reject) => {
				running.waiting.set(id, { resolve, reject });
				running.child.send({ ...request, id }, (error) => error && reject(error));
			});
		} finally {
			enough.removeEventListener("abort", giveUp);
			running.waiting.delete(id);
			if (running.waiting.size === 0 && this.#running === running) {
				this.#idle = setTimeout(() => this.stop(), IDLE_MS).unref();
			}
		}
	}

	stop(): void {
		clearTimeout(this.#idle);
		this.#running?.child.kill("SIGKILL");
		this.#running = undefined;
	}

	#start(): Running {
		const waiting: Running["waiting"] = new Map();
		// It needs nothing of Pi's environment, where keys may be.
		const child = fork(this.#program, [], {
			env: {},
			execArgv: ["--disable-warning=ExperimentalWarning"],
			serialization: "advanced",
			stdio: ["ignore", "ignore", "pipe", "ipc"],
		});
		let complaint = "";
		child.stderr?.setEncoding("utf8").on("data", (text: string) => {
			complaint = (complaint + text).slice(-1_000);
		});
		child.on("message", (reply: SpeakReply) => {
			if (reply.kind === "spoken") waiting.get(reply.id)?.resolve(reply.speech);
			else waiting.get(reply.id)?.reject(new Error(reply.error));
		});
		const ended = (why: string) => {
			if (this.#running?.child === child) this.#running = undefined;
			for (const { reject } of waiting.values()) reject(new Error(`the voice ended (${why}) ${complaint}`.trim()));
		};
		child.on("error", (error) => ended(error.message));
		child.on("close", (code, signal) => ended(String(signal ?? code)));
		return { child, waiting };
	}
}
