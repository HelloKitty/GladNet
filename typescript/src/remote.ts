import type { IDisposable, IReliableClientTransport } from "./contracts";

export type BinaryRemote = RemoteEvent<(frame: buffer) => void>;

/** A single reliable RemoteEvent carries both directions. Each call hands the
 * serializer's exact buffer directly to the engine, with no extra envelope. */
export class RobloxClientTransport implements IReliableClientTransport {
	constructor(private readonly remote: BinaryRemote) {
		assert(remote.IsA("RemoteEvent"), "GladNet4 requires a reliable RemoteEvent");
	}

	public subscribe(receive: (frame: buffer) => void, disconnected: () => void): IDisposable {
		const link = this.remote.OnClientEvent.Connect(receive);
		const destroyed = this.remote.Destroying.Connect(disconnected);
		return {
			dispose() {
				link.Disconnect();
				destroyed.Disconnect();
			},
		};
	}

	public send(data: buffer): void {
		this.remote.FireServer(data);
	}
}
