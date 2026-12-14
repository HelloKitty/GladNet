# GladNet4 for roblox-ts

A client networking library in the GladNet4 repository. It combines the GladNet session and serializer contracts with the concrete-type routing and handler base classes from Glader.Essentials.MessageHandler. The C# projects are independent.

## Wire contract

Use **one reliable RemoteEvent** in both directions. Each FireServer call contains exactly one buffer holding one complete serialized message. The server sends the same shape with FireClient. There is no GladNet header, length prefix, batch, JSON conversion, or client HTTP call. The codec determines the bytes. A Roblox server can batch messages for a backend independently.

The transport checks for RemoteEvent at runtime. UnreliableRemoteEvent is incompatible with the type and is rejected. Sent means the client handed the message to the transport. Use an application acknowledgement when a command must be confirmed by a backend. Reconnect and replay policies belong to the game.

## Use

```ts
import {
    BaseSpecificMessageHandler, DefaultMessageHandlerService, ManagedSession,
    RobloxClientTransport, SendResult, SessionMessageContext,
} from "@rbxts/gladnet4";
import { RunService } from "@rbxts/services";
import { CMSG_PING_Payload, SMSG_PONG_Payload, GamePacketPayload, Serializer } from "../shared/freecraft";

type Context = SessionMessageContext<GamePacketPayload>;

class PongHandler extends BaseSpecificMessageHandler<SMSG_PONG_Payload, GamePacketPayload, Context> {
    constructor() { super(SMSG_PONG_Payload); }

    public handleMessage(context: Context, packet: SMSG_PONG_Payload) {
        print(context.details.connectionId, packet.Ping);
    }
}

const handlers = new DefaultMessageHandlerService<GamePacketPayload, Context>();
handlers.register(new PongHandler());

export function connect(remote: RemoteEvent) {
    const session = new ManagedSession<GamePacketPayload, GamePacketPayload>({
        details: { connectionId: 1 },
        transport: new RobloxClientTransport(remote),
        codec: {
            serialize: packet => Serializer.serialize(packet),
            deserialize: bytes => Serializer.deserialize(bytes),
        },
        handlers,
        onClose: (reason, cause) => warn(reason, cause),
    });
    session.start(RunService.Heartbeat);
    const result = session.sendMessage(new CMSG_PING_Payload({ Ping: 1, Latency: 0 }));
    assert(result === SendResult.Sent);
    return session;
}
```

- The codec must return an exact-size buffer. A transport borrows it through the synchronous send. Never send unused capacity from a scratch buffer. Roblox manages its own network copies.
- A received buffer stays in a bounded FIFO until dispatch. The codec receives the same buffer reference. One session context is shared with its handlers. Each successful decode must return a class instance whose metatable identifies its registered constructor.
- Bind directly with `handlers.bind(MessageClass, handler)` or register objects based on `BaseSpecificMessageHandler` and `BaseDefaultMessageHandler`. Override `extraBindings` to add routes. Later bindings replace earlier bindings. Unhandled packets increment `session.stats.unhandled`.
- A handler can return void or Promise<void>. One ordered reader awaits each handler before advancing. A yielding handler pauses the inbox while sends remain immediate. Keep handlers short. Avoid awaiting a later message from the same inbox. Use `context.connectionService.getState()` before continuing delayed work after a disconnect.
- Supply a signal to `start` or call `start()` and invoke `processIncoming()` from your own tick. The drain processes at most the queue snapshot at its start. The default budget is 1 ms or 128 messages, checked between packets. A single expensive handler can exceed it.
- Defaults allow 64 KiB per message, 1 MiB of pending buffers and 256 pending messages. Set `limits` per session to suit the game. Invalid frames, overflow, codec failures, rejected handlers, transport destruction and send failures terminate the session and release pending packets. Handle `onClose` and create a fresh session if needed. `dispose()` is idempotent and disconnects listeners. It does not destroy the server-owned RemoteEvent.
- Pass different incoming and outgoing type arguments to restrict message direction. FreecraftCore is an example consumer and is not a dependency.

## Build and test

Use Node.js with npm and the standalone Luau CLI (tested with 0.750). Place the CLI on PATH, set LUAU_EXE to its absolute path, or put it at .tools/luau.exe. Run in this directory.

```powershell
npm ci --ignore-scripts
npm test
npm pack
```

The package is private. Install the resulting local tarball from the game project. Include node_modules/@rbxts in the consumer's Rojo mapping. For a new packaged version, bump the package version before packing, then update the consuming project's dependency and lockfile. The tests run against emitted Luau with a small package import shim and mock signals, plus TypeScript consumer checks. Validate the actual RemoteEvent and any game-specific adapter in Studio.
