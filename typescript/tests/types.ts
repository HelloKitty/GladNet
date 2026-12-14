import {
	BaseDefaultMessageHandler, BaseSpecificMessageHandler, DefaultMessageHandlerService,
	ManagedSession, MessageCodec, SessionMessageContext, SendResult, RobloxClientTransport,
} from "../out";

class Ping { constructor(readonly id: number) {} }
class Chat { constructor(readonly text: string) {} }
class Pong { constructor(readonly reply: number) {} }
type Incoming = Ping | Chat;
type Context = SessionMessageContext<Pong>;

class PingHandler extends BaseSpecificMessageHandler<Ping, Incoming, Context> {
	constructor() { super(Ping); }
	public handleMessage(ctx: Context, request: Ping) {
		const status: SendResult = ctx.messageService.sendMessage(new Pong(request.id));
		assert(status === SendResult.Sent);
	}
}
class Fallback extends BaseDefaultMessageHandler<Incoming, Context> {
	public async handleMessage(_ctx: Context, _m: Incoming) {}
}
const handlers = new DefaultMessageHandlerService<Incoming, Context>();
handlers.register(new PingHandler(), new Fallback());
handlers.bind(Chat, { handleMessage(_ctx, value) { print(value.text); } });
// @ts-expect-error A ping handler cannot handle a chat packet.
handlers.bind(Chat, new PingHandler());
// @ts-expect-error An outgoing packet cannot be registered as incoming.
handlers.bind(Pong, { handleMessage() {} });
declare const session: ManagedSession<Incoming, Pong>;
session.sendMessage(new Pong(123));
// @ts-expect-error Wrong direction.
session.sendMessage(new Ping(123));
declare const codec: MessageCodec<Incoming, Pong>;
const decoded = codec.deserialize(buffer.create(16));
const message: Incoming = decoded;
const encoded: buffer = codec.serialize(new Pong(1));

declare const unreliable: UnreliableRemoteEvent<(data: buffer) => void>;
// @ts-expect-error Only a reliable RemoteEvent belongs in this transport.
new RobloxClientTransport(unreliable);
