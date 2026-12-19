# EnderWire 0.0.135

1. Download the JAR for your operating system: `windows`, `macos`, or `linux`.
2. Put that JAR into the Minecraft instance mods folder. The matching gateway bundle is included in the JAR.
3. The matching server ZIP is optional and can be placed beside the JAR for development or testing gateway updates; it takes precedence over the embedded bundle.
4. Start Minecraft with Fabric, then follow the chat prompt to choose a password and open the browser address shown in chat.

Use `/enderwire help` for commands. `/enderwire status` checks the gateway; `/enderwire start` and `/enderwire stop` control it. Change settings with `/enderwire port <port>`, `/enderwire host local|lan`, and `/enderwire password <new-password>`.

Settings: `enderwire/config.json` next to the JAR. Saved data: `enderwire/userdata/`. Clearable image cache: `enderwire/userdata/cache/`.
