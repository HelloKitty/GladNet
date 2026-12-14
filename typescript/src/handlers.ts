/** Match the concrete class returned by the decoder, including roblox-ts
 * class instances reconstructed by a binary codec. No runtime type strings. */
export type MessageClass<T extends object> = new (...args: never[]) => T;
export type HandlerResult = void | Promise<void>;

export interface IMessageHandler<T, Context> {
	handleMessage(context: Context, message: T): HandlerResult;
}

export interface IMessageHandlerService<Base, Context> {
	/** Yields for an asynchronous handler. False means no handler was bound. */
	handleMessage(context: Context, message: Base): boolean;
}

export interface ITypeBinder<Base extends object, Context> {
	bind<T extends Base>(ctor: MessageClass<T>, handler: IMessageHandler<NoInfer<T>, Context>): void;
	bindDefault(handler: IMessageHandler<Base, Context>): void;
}

export interface ITypeBindable<Base extends object, Context> {
	bindTo(binder: ITypeBinder<Base, Context>): void;
}

export abstract class BaseSpecificMessageHandler<T extends Base, Base extends object, Context>
	implements IMessageHandler<T, Context>, ITypeBindable<Base, Context> {
	constructor(private readonly messageType: MessageClass<T>) {}

	public abstract handleMessage(context: Context, message: T): HandlerResult;

	public bindTo(binder: ITypeBinder<Base, Context>): void {
		binder.bind(this.messageType, this);
		this.extraBindings(binder);
	}

	protected extraBindings(_binder: ITypeBinder<Base, Context>): void {}
}

export abstract class BaseDefaultMessageHandler<Base extends object, Context>
	implements IMessageHandler<Base, Context>, ITypeBindable<Base, Context> {
	public abstract handleMessage(context: Context, message: Base): HandlerResult;

	public bindTo(binder: ITypeBinder<Base, Context>): void {
		binder.bindDefault(this);
	}
}

export class DefaultMessageHandlerService<Base extends object, Context>
	implements ITypeBinder<Base, Context>, IMessageHandlerService<Base, Context> {
	private readonly routes = new Map<object, IMessageHandler<Base, Context>>();
	private fallback?: IMessageHandler<Base, Context>;

	/** Binding the same concrete type again replaces its handler, as in Essentials. */
	public bind<T extends Base>(ctor: MessageClass<T>, handler: IMessageHandler<NoInfer<T>, Context>): void {
		this.routes.set(ctor, handler as IMessageHandler<Base, Context>);
	}

	public bindDefault(handler: IMessageHandler<Base, Context>): void {
		this.fallback = handler;
	}

	public register(...handlers: ITypeBindable<Base, Context>[]): this {
		for (const handler of handlers) handler.bindTo(this);
		return this;
	}

	public handleMessage(context: Context, message: Base): boolean {
		const ctor = getmetatable(message);
		const handler = (ctor !== undefined ? this.routes.get(ctor as object) : undefined) ?? this.fallback;
		if (handler === undefined) return false;

		const pending = handler.handleMessage(context, message);
		if (pending !== undefined) {
			const [ok, cause] = pending.await();
			if (!ok) error(tostring(cause));
		}
		return true;
	}
}
