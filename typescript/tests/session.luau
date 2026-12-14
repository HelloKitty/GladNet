local checks = 0
local function check(x, why)
	assert(x, why or "check failed")
	checks += 1
end
local function signal()
	local callbacks = {}
	return {
		Connect = function(_, f)
			callbacks[f] = true
			return {Disconnect = function() callbacks[f] = nil end}
		end,
		fire = function(_, ...)
			for fn in callbacks do fn(...) end
		end,
		empty = function() return next(callbacks) == nil end,
	}
end

local cls = {}
local function packet(id) return setmetatable({id=id},cls) end
local function frame(id)
	local b=buffer.create(4)
	buffer.writeu32(b,0,id)
	return b
end
local codec = {
	serialize=function(v) return frame(v.id) end,
	deserialize=function(data)
		assert(buffer.len(data)==4)
		return packet(buffer.readu32(data,0))
	end,
}
local function fixture(limits, other)
	local state={received={},sent={},subscriptions=0,stops=0}
	local transport={}
	function transport:subscribe(receive,disconnected)
		state.receive=receive
		state.disconnected=disconnected
		state.subscriptions+=1
		return {dispose=function() state.subscriptions-=1 end}
	end
	function transport:send(data)
		table.insert(state.sent,data)
	end
	local handlers=net.DefaultMessageHandlerService.new()
	handlers:bind(cls,{handleMessage=function(_,ctx,msg)
		check(ctx.details.connectionId==87)
		table.insert(state.received,msg.id)
	end})
	local opts={details={connectionId=87},codec=codec,transport=transport,handlers=handlers,limits=limits,
		onClose=function(reason,cause)
			state.reason=reason
			state.cause=cause
			state.stops+=1
		end}
	for k,v in other or {} do opts[k]=v end
	state.session=net.ManagedSession.new(opts)
	state.handlers=handlers
	return state
end
local limited=fixture({maxQueuedMessages=3,maxReadsPerTick=1})
local session=limited.session
check(session:sendMessage(packet(1))==net.SendResult.Disconnected)
session:start()
check(not pcall(session.start,session))
for i=1,3 do limited.receive(frame(i)) end
check(#limited.received==0 and session.stats.pendingBytes==12)
for i=1,100 do
	session:processIncoming()
	check(#limited.received==i and limited.received[i]==i)
	limited.receive(frame(i+3))
	check(session:sendMessage(packet(i))==net.SendResult.Sent and #limited.sent==i)
	check(buffer.readu32(limited.sent[i],0)==i)
end
check(session.stats.sentBytes==400 and session.stats.pendingMessages==3)
session:disconnect()
session:dispose()
limited.receive(frame(9))
check(limited.subscriptions==0 and limited.stops==1 and limited.reason=="disposed")
check(session.stats.pendingMessages==0 and session.stats.pendingBytes==0 and not pcall(session.start,session))
check(session:sendMessage(packet(2))==net.SendResult.Disconnected)

local routes=net.DefaultMessageHandlerService.new()
check(not routes:handleMessage({},packet(42)))
local bindings=0
routes:bindDefault({handleMessage=function() bindings+=1 end})
routes:bind(cls,{handleMessage=function() bindings+=10 end})
check(routes:handleMessage({},{}))
check(routes:handleMessage({},packet(1)))
routes:bind(cls,{handleMessage=function() bindings+=100 end})
check(routes:handleMessage({},packet(2)) and bindings==111)

local y=fixture({readBudgetSeconds=10})
y.session:start()
local seen={}
y.handlers:bind(cls,{handleMessage=function(_,ctx,msg)
	table.insert(seen,msg.id)
	if msg.id==1 then
		y.session:processIncoming()
		check(ctx.messageService:sendMessage(packet(100))==net.SendResult.Sent)
		y.receive(frame(3))
		return {await=function() coroutine.yield();return true end}
	end
end})
y.receive(frame(1));y.receive(frame(2))
local pending=coroutine.create(function() y.session:processIncoming() end)
check(coroutine.resume(pending))
check(coroutine.status(pending)=="suspended")
y.session:processIncoming()
check(y.session:sendMessage(packet(200))==net.SendResult.Sent and #y.sent==2)
check(#seen==1 and y.session.stats.pendingMessages==2)
check(coroutine.resume(pending))
check(#seen==2 and seen[2]==2)
y.session:processIncoming()
check(#seen==3 and seen[3]==3)

local z=fixture({readBudgetSeconds=0.000000001})
z.session:start()
z.receive(frame(1));z.receive(frame(2))
z.session:processIncoming()
check(#z.received==1 and z.session.stats.pendingMessages==1)

for _,q in {{maxQueuedMessages=1},{maxQueuedBytes=6,maxPacketBytes=5}} do
	local c=fixture(q)
	c.session:start()
	c.receive(frame(1));c.receive(frame(2))
	check(c.reason=="receive-overflow" and c.session.stats.pendingBytes==0)
end
for _,limit in {{maxReadsPerTick=0},{maxQueuedBytes=3},{maxPacketBytes=0},{readBudgetSeconds=0/0},{maxQueuedMessages=1.1}} do
	check(not pcall(fixture,limit))
end
for _,v in {buffer.create(0),buffer.create(5),false,42,{}} do
	local c=fixture({maxPacketBytes=4})
	c.session:start()
	c.receive(v)
	check(c.reason=="invalid-packet")
end
for _,handler in {function() error("throw") end,function() return {await=function() return false,"rejected" end} end} do
	local c=fixture()
	c.handlers:bind(cls,{handleMessage=handler})
	c.session:start()
	c.receive(frame(1));c.receive(frame(2))
	c.session:processIncoming()
	check(c.reason=="read-error" and c.cause and c.subscriptions==0 and c.session.stats.pendingMessages==0)
end
local bad=fixture()
bad.session:start()
bad.receive(buffer.create(1))
bad.session:processIncoming()
check(bad.reason=="read-error")

local badWrite=fixture({maxPacketBytes=3})
badWrite.session:start()
check(badWrite.session:sendMessage(packet(1))==net.SendResult.Error and #badWrite.sent==0)
check(badWrite.reason=="write-error")
local broken=fixture(nil,{transport={subscribe=function() error("failed") end}})
check(not pcall(broken.session.start,broken.session) and broken.reason=="start-error")

local remote={OnClientEvent=signal(),Destroying=signal(),calls=0}
function remote:IsA(name) return name=="RemoteEvent" end
function remote:FireServer(...)
	self.calls+=1
	check(select("#",...)==1)
	self.last=...
end
local transport=net.RobloxClientTransport.new(remote)
check(not pcall(net.RobloxClientTransport.new,{IsA=function() return false end}))
local out=frame(777)
local input=frame(42)
local tick=signal()
local t=fixture(nil,{transport=transport,codec={
	serialize=function()return out end,
	deserialize=function(b)
		check(b==input,"incoming buffer was copied")
		return codec.deserialize(b)
	end
}})
t.session:start(tick)
check(t.session:sendMessage(packet(777))==net.SendResult.Sent)
check(remote.calls==1 and remote.last==out,"send delayed, copied, or envelope added")
remote.OnClientEvent:fire(input)
check(#t.received==0)
tick:fire(0)
check(t.received[1]==42)
remote.Destroying:fire()
check(t.reason=="transport-closed" and tick:empty() and remote.OnClientEvent:empty() and remote.Destroying:empty())
print("PASS GladNet4 client",checks,"checks")
