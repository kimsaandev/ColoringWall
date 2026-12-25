# Coloring Wall

English · [한국어](README.ko.md)　|　[Download for Windows x64](https://github.com/kimsaandev/ColoringWall/releases/latest/download/ColoringWall-win-x64.zip) · [Releases](https://github.com/kimsaandev/ColoringWall/releases)

**Turn a projector into a coloring page everyone can paint from their phones.** Visitors scan a QR code, pick a color and tap a shape. The shared wall and every connected phone update together.

![Two phone browsers taking turns coloring a whale, a lighthouse and a sailboat on a shared projection.](docs/coloring-wall-demo.gif)

*Captured from one wall and two mobile browser sessions using simulated taps. The QR code in the recording points to a local test server.*

Run a session in a gallery, classroom or festival booth. No accounts or phone app are required. The drawing, font and QR code are served locally, so the Windows bundle works on a local network without internet access.

## Start a session

### Windows x64

1. [Download the portable ZIP](https://github.com/kimsaandev/ColoringWall/releases/latest/download/ColoringWall-win-x64.zip), extract the whole folder and double-click **Start.cmd**. The bundle includes Node.js.
2. Open the **Wall** link printed in the console on the computer connected to the projector. If several addresses appear, choose the one on the same network as the phones.
3. Put the browser in full screen. Visitors can scan the QR code or open the **Phone** address. Keep the console open during the session.

### From source

Use Node.js 22 or newer with npm.

```sh
git clone https://github.com/kimsaandev/ColoringWall.git
cd ColoringWall
npm ci
npm start
```

For a quick preview on one computer, open the [wall](http://127.0.0.1:3000/?mode=wall) and a [coloring tab](http://127.0.0.1:3000/) side by side. For phones, use the LAN address printed in the terminal. A QR code generated on `localhost` points back to the scanning device.

## Color together

| Control | What it does |
| --- | --- |
| **EN / KO** | Changes the language for this browser. English is the default. Visitors can use different languages on the same wall. |
| **Palette** | Pick one of 17 colors and tap inside a shape. Anyone can recolor an area. The eraser restores the paper in that area. |
| **+ / −** | Zoom up to 4× and drag to pan. Tap the zoom number to fit the page again. |
| **Undo** | Removes your most recent fill from this connection. Other visitors’ later fills stay in place. |
| **Online** | Counts all connected views, including the display and any operator tabs. |

### Host controls

The console prints three links for each network address.

- **Phone** opens the palette at `/`.
- **Wall** opens the read-only projection at `/?mode=wall`. Its QR code contains just the phone address.
- **Operator** opens a private wall view with **Reset wall**. Confirm to clear the drawing for everyone. Keep the operator link and console off the projector.

The server keeps one shared drawing in memory. New and reconnecting devices receive the current picture. Reconnecting starts a new undo history for that device. At 10,000 fills, undo a move or reset the wall before continuing. Press **Ctrl+C** to stop the server. Stopping it clears the drawing and invalidates the operator link.

## Bring your own drawing

Put a **PNG, JPEG or self-contained SVG** in `public/` on the server. Use dark, continuous outlines on white or transparent paper, with spaces large enough to tap. For SVGs, set explicit width and height. The included [Whale Bay drawing](public/artwork.svg) is 1440 × 900.

With the server stopped, set `ARTWORK` to the filename and restart. In a PowerShell session in the source folder, a file named `private-poster.png` can be selected with these commands.

```powershell
$env:ARTWORK = "private-poster.png"
npm start
```

In the portable folder, use `.\Start.cmd` in place of `npm start`. Reload each screen after switching drawings. Names beginning with `private-` are ignored by Git, but any active drawing is visible to everyone on the network. Only use artwork you may share.

## Network and troubleshooting

- Use a trusted LAN. This is a local HTTP and WebSocket server. Anyone who can reach it can paint, and traffic is unencrypted. Keep it off the public internet.
- The default port is **3000**. Set `PORT` to change it or `HOST=127.0.0.1` for a preview limited to the server computer.
- If phones cannot join, check the network address, guest Wi-Fi isolation, VPN and the firewall for the selected TCP port on your private network. Append `?debug` to the phone URL for the connection and drawing size.
- If a fill spills into another area, check for gaps in the outline. The canvas groups connected light pixels at load time and preserves the original shading when recoloring.

## Development

| Command | Coverage |
| --- | --- |
| `npm test` | Fill boundaries, replay and erasing, HTTP routes, QR output, WebSocket ordering and operator permissions. |
| `npm run test:browser` | A wall and two mobile browser contexts with QR decoding, language persistence, zoom, coloring, undo and reset. Requires Chrome or `CHROME_PATH`. |
| `pwsh -File ./scripts/package-windows.ps1` | Builds a portable Windows x64 ZIP under `dist/`. |

The browser check simulates touch input. Test your own phones, projector and venue Wi-Fi before an event. See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled components.

## License

Coloring Wall is licensed under the [MIT License](LICENSE). Third-party components retain their own licenses. See [third-party notices](THIRD_PARTY_NOTICES.md).
