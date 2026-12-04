# Release checklist

EnderWire is prepared as a standalone application and Fabric client mod. It is not an npm library. Keep `private: true` and `license: UNLICENSED` until the owner chooses a distribution license and a repository visibility policy.

Before publishing a source repository or distributing a build:

- Choose and add a license that covers the source, mod, and bundled assets. Review Minecraft asset and trademark requirements separately.
- Set the canonical repository URL in package metadata and project contact links.
- `jar mod.lnk` has been removed from the current working tree and kept locally under ignored `.local/publishing-review/`. Earlier commits still contain it; review the shortcut target and clean repository history if it includes private paths before making history public.
- Review every committed file for local paths, credentials, private configuration, and machine-specific shortcuts. `config.json`, `.local`, build output, and launcher files must stay out of release archives.
- Run the documented build and test commands on a clean checkout with supported Node.js/Bun and JDK versions.
- Build the Windows, macOS, and Linux `release/enderwire-v<version>-<platform>.jar` files and matching `enderwire-server-<version>-<platform>.zip` files, then verify each JAR contains its platform's `server-bundle-<platform>.zip`, mod ID, and bundled Node runtimes.
- Write release notes, attach checksums for distributed artifacts, and keep local `config.json` files and game bridge settings out of releases.

This checklist records release preparation only. It does not authorize publishing or change the project license.
