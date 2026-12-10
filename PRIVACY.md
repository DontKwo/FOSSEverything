# Privacy Statement

FOSSEverything opens and saves your files on your own computer. It has no account system, no telemetry, no analytics and no crash reporting, and it does not upload the files you work on.

Some features connect to the network. Each one runs only when you start it. The table is the complete list. An automated check ([network claims test](tests/test_network_claims.py)) fails the build when code that can open a connection is added without a row here.

## Features That Use the Network

| Feature | When it connects | Where it connects | What is sent |
| :--- | :--- | :--- | :--- |
| Update check | When you ask for it in Settings, or at startup if you turn on automatic checks (off by default) | `api.github.com`, then GitHub release downloads (`SHA256SUMS.txt` verified) if you choose to install | The app version |
| Background removal model download | The first time you use a background removal model that is not on disk yet | `github.com` (rembg release files) | Nothing about your images |
| Sherlock Username Search | When you run a search | `data.sherlockproject.xyz` for the site list, then each site searched (several hundred) | The username you typed |
| Data Broker Remover | Only when you explicitly ask to refresh public registries, check broker form URLs, or send/poll using your own mail server (drafting local letters and Send/Forms HTML pages is offline) | Public state registry endpoints or your configured SMTP/IMAP mail host | Your deleted-broker request emails (only if you trigger SMTP send) |
| Playlist online sync | When you connect Spotify or YouTube and import or export a playlist | `accounts.spotify.com`, `api.spotify.com`, Google sign-in and the YouTube Data API | Your sign-in (in your browser), playlist and track names |
| Network Monitor | While the monitor is running | Your DNS resolver, for reverse lookups of addresses your computer already talks to | Those IP addresses |
| Grammar check | When you run a grammar check | A LanguageTool process on your own computer. It needs Java and a local LanguageTool copy; the app does not download them | Nothing leaves your computer |
| Opens links in the default browser | When you click an external link, such as the map link for photo GPS data | The site in the link (`openstreetmap.org` for map links) | What the link contains, such as coordinates |
| Single-instance IPC on 127.0.0.1 | At startup | Port 47891 on your own computer | File paths from a second launch |

Audio and video playback uses a local stream server on `127.0.0.1` with a random port. It serves only files you opened.

## Data Stored on Your Computer

| Data | Location |
| :--- | :--- |
| Settings, favourites and recent files | `~/.fosseverything/settings.json` |
| Network Monitor history | `~/.fosseverything/network_monitor.db` (grows while the monitor runs; clear it inside the tool) |
| Username Search site list and saved reports | `~/.fosseverything/sherlock/` and `~/.fosseverything/sherlock_reports/` |
| Data Broker Remover state and drafted letters | `~/.fosseverything/data_brokers/` |
| Spotify or YouTube sign-in tokens, only if you connect an account | inside `~/.fosseverything/` |
| Background removal models | `~/.u2net/` |

Delete these folders to remove everything the app stored.

## Inspecting the Code

Processing logic is in the `app/features/<feature>/ops.py` modules. See [Contributing Guidelines](CONTRIBUTING.md) and [Developer Guide](docs/DEVELOPMENT.md).

## Related Documentation

- [Project Overview](README.md)
- [Security Policy](SECURITY.md)
- [User Guide](docs/USER_GUIDE.md)
- [MIT License](LICENSE)
