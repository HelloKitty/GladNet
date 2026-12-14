/** A transport packet holds exactly one complete serialized message. */
export interface IMessageSerializer<T> {
	readonly serialize: (message: T) => buffer;
}

export interface IMessageDeserializer<T> {
	readonly deserialize: (data: buffer) => T;
}

export type MessageCodec<Incoming, Outgoing = Incoming> =
	IMessageDeserializer<Incoming> & IMessageSerializer<Outgoing>;

export interface IDisposable {
	dispose(): void;
}

/** Ordered and reliable. A transport must consume the outgoing buffer before
 * returning and transfer ownership of each incoming buffer to the receiver. */
export interface IReliableClientTransport {
	subscribe(receive: (data: buffer) => void, disconnected: () => void): IDisposable;
	send(data: buffer): void;
}

export enum SendResult {
	/** Submitted to the transport. No application acknowledgement is implied. */
	Sent = 1,
	Disconnected = 2,
	Error = 3,
}

export interface IMessageSendService<T> {
	sendMessage(message: T): SendResult;
}

export enum ConnectionState {
	Created,
	Connected,
	Closed,
}

export interface INetworkConnectionService extends IDisposable {
	getState(): ConnectionState;
	disconnect(): void;
}

export interface SessionDetails {
	readonly connectionId: number;
}

export interface SessionMessageContext<Outgoing> {
	readonly details: SessionDetails;
	readonly connectionService: INetworkConnectionService;
	readonly messageService: IMessageSendService<Outgoing>;
}

export interface SessionStats {
	readonly sentMessages: number;
	readonly sentBytes: number;
	readonly receivedMessages: number;
	readonly receivedBytes: number;
	readonly dispatched: number;
	readonly unhandled: number;
	readonly pendingBytes: number;
	readonly pendingMessages: number;
}
