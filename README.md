# GladNet (Glader's Library of Advanced Development for Network Emulation Technologies)

Introducing GladNet4, the 4th generation of the .NET/C# GladNet networking library.
Originally designed for the niche of server/client network game emulation, GladNet has evolved into a generalized C#/.NET networking library, with a continued focus on games networking. GladNet4 offers a collection of APIs that enable developers to quickly build client or server software in .NET/C#. The library features an extendable API, supporting multiple cryptography schemes and serializers, making it highly adaptable.

The [GladNet4 roblox-ts client](typescript/README.md) includes typed message handlers, a codec interface, and an ordered client session over a reliable Roblox RemoteEvent.

## Features

**Client**
- [x] Async
- [x] TCP
- [x] Websockets
- [x] [FreecraftCore.Serializer](https://www.github.com/FreecraftCore) (Attribute-based custom binary protocol serializer)
- [ ] JSON
- [x] Protobuf
- [ ] XML

**Server**

- [x] Async
- [x] TCP
- [x] Websockets

## License

Contributions including pull requests, commits, notes, dumps, gists or anything else in the repository are licensed under the below licensing terms.

AGPL with the exception that an unrestricted perpetual non-exclusive license is granted to [HelloKitty](https://www.github.com/HelloKitty) (Andrew Blakely)
