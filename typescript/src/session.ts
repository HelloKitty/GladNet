import {
	ConnectionState, IDisposable, IMessageSendService, INetworkConnectionService, IReliableClientTransport,
	MessageCodec, SendResult, SessionDetails, SessionMessageContext, SessionStats,
} from "./contracts";
import type { IMessageHandlerService } from "./handlers";

export interface NetworkConnectionOptions {
	readonly maxPacketBytes: number;
	readonly maxQueuedBytes: number;
	readonly maxQueuedMessages: number;
	readonly maxReadsPerTick: number;
	/** Cooperative time limit checked between messages. */
	readonly readBudgetSeconds: number;
}

export const defaults: NetworkConnectionOptions = {
	maxPacketBytes: 65536,
	maxQueuedBytes: 1048576,
	maxQueuedMessages: 256,
	maxReadsPerTick: 128,
	readBudgetSeconds: 0.001,
};

export type CloseReason = "disposed" | "transport-closed" | "invalid-packet" | "receive-overflow"
	| "read-error" | "write-error" | "start-error";

export interface SessionOptions<Incoming extends object, Outgoing extends object> {
	readonly details: SessionDetails;
	readonly transport: IReliableClientTransport;
	readonly codec: MessageCodec<Incoming, Outgoing>;
	readonly handlers: IMessageHandlerService<Incoming, SessionMessageContext<Outgoing>>;
	readonly limits?: Partial<NetworkConnectionOptions>;
	readonly onClose?: (reason: CloseReason, cause?: unknown) => void;
}

function checkedLimits(overrides?: Partial<NetworkConnectionOptions>): NetworkConnectionOptions {
	const limits = { ...defaults, ...overrides };
	for (const [key, value] of pairs(limits)) {
		assert(typeIs(value, "number") && value > 0 && value < math.huge, "Invalid limit: " + key);
		if (key !== "readBudgetSeconds") assert(value % 1 === 0, "Fractional limit: " + key);
	}
	assert(limits.maxPacketBytes <= 16 * 1024 * 1024, "Packet exceeds 16 MiB");
	assert(limits.maxQueuedBytes >= limits.maxPacketBytes, "Queue cannot hold a maximum-size packet");
	return limits;
}

/** One connection, one ordered inbox. Send immediately, including during a
 * yielding handler. A closed session is terminal. Use a new one to reconnect. */
export class ManagedSession<Incoming extends object, Outgoing extends object>
	implements IMessageSendService<Outgoing>, INetworkConnectionService {
	public readonly context: SessionMessageContext<Outgoing>;
	private readonly limits: NetworkConnectionOptions;
	private readonly inbox = new Array<buffer | undefined>();
	private head = 0;
	private readonly counters = {
		sentMessages: 0, sentBytes: 0, receivedMessages: 0, receivedBytes: 0,
		dispatched: 0, unhandled: 0, pendingBytes: 0, pendingMessages: 0,
	};
	public readonly stats: SessionStats = this.counters;
	private status = ConnectionState.Created;
	private subscription?: IDisposable;
	private readSignal?: RBXScriptConnection;
	private reading = false;

	constructor(private readonly config: SessionOptions<Incoming, Outgoing>) {
		this.limits = checkedLimits(config.limits);
		this.context = { details: config.details, connectionService: this, messageService: this };
	}

	public getState(): ConnectionState { return this.status; }

	/** Omit the signal if the host already has a network tick. */
	public start(signal?: RBXScriptSignal<(dt: number) => void>): void {
		assert(this.status === ConnectionState.Created, "Session already started or closed");
		this.status = ConnectionState.Connected;
		const [ok, cause] = pcall(() => {
			const subscription = this.config.transport.subscribe(this.receive, () => this.close("transport-closed"));
			if (!this.connected()) {
				subscription.dispose();
				return;
			}
			this.subscription = subscription;
			if (signal !== undefined) this.readSignal = signal.Connect(() => this.processIncoming());
		});
		if (!ok) {
			this.close("start-error", cause);
			error(tostring(cause));
		}
	}

	private connected(): boolean { return this.status === ConnectionState.Connected; }

	// Keep only the buffer reference. A bounded ring avoids per-message wrappers
	// and shifting the remaining queue when the first message is removed.
	private readonly receive = (data: buffer): void => {
		if (!this.connected()) return;
		if (!typeIs(data, "buffer")) return this.close("invalid-packet");
		const size = buffer.len(data);
		if (size === 0 || size > this.limits.maxPacketBytes) return this.close("invalid-packet");
		const stats = this.counters;
		if (stats.pendingMessages >= this.limits.maxQueuedMessages ||
			stats.pendingBytes + size > this.limits.maxQueuedBytes) {
			return this.close("receive-overflow");
		}
		this.inbox[(this.head + stats.pendingMessages) % this.limits.maxQueuedMessages] = data;
		stats.pendingMessages++;
		stats.pendingBytes += size;
		stats.receivedMessages++;
		stats.receivedBytes += size;
	};

	private readonly sendNow = (message: Outgoing): SendResult => {
		const data = this.config.codec.serialize(message);
		const size = buffer.len(data);
		assert(size > 0 && size <= this.limits.maxPacketBytes, "Invalid serialized packet length");
		if (!this.connected()) return SendResult.Disconnected;
		this.config.transport.send(data);
		this.counters.sentMessages++;
		this.counters.sentBytes += size;
		return SendResult.Sent;
	};

	public sendMessage(message: Outgoing): SendResult {
		if (!this.connected()) return SendResult.Disconnected;
		const [ok, result] = pcall(this.sendNow, message);
		if (ok) return result;
		this.close("write-error", result);
		return SendResult.Error;
	}

	private readonly drain = (): void => {
		const deadline = os.clock() + this.limits.readBudgetSeconds;
		const stats = this.counters;
		// Only process the snapshot. Reentrant arrivals wait for the next tick.
		const count = math.min(this.limits.maxReadsPerTick, stats.pendingMessages);
		for (let i = 0; i < count && this.connected(); i++) {
			const data = this.inbox[this.head]!;
			this.inbox[this.head] = undefined;
			this.head = (this.head + 1) % this.limits.maxQueuedMessages;
			stats.pendingMessages--;
			stats.pendingBytes -= buffer.len(data);
			const packet = this.config.codec.deserialize(data);
			if (!this.connected()) return;
			if (this.config.handlers.handleMessage(this.context, packet)) stats.dispatched++;
			else stats.unhandled++;
			if (os.clock() >= deadline) break;
		}
	};

	public processIncoming(): void {
		if (this.reading || !this.connected() || this.counters.pendingMessages === 0) return;
		this.reading = true;
		const [ok, cause] = pcall(this.drain);
		this.reading = false;
		if (!ok) this.close("read-error", cause);
	}

	private close(reason: CloseReason, cause?: unknown): void {
		if (this.status === ConnectionState.Closed) return;
		this.status = ConnectionState.Closed;
		this.readSignal?.Disconnect();
		this.readSignal = undefined;
		table.clear(this.inbox);
		this.counters.pendingBytes = 0;
		this.counters.pendingMessages = 0;
		const subscription = this.subscription;
		this.subscription = undefined;
		subscription?.dispose();
		this.config.onClose?.(reason, cause);
	}

	public disconnect(): void { this.close("disposed"); }
	public dispose(): void { this.disconnect(); }
}
