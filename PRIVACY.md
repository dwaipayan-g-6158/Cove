# Cove browser extension: privacy policy

Effective 16 December 2026. This policy covers the **Cove extension for Microsoft Edge** (it also runs in other Chromium browsers). The extension is the browser companion to a Cove account: Cove is a private bookmark service, and your links live in Cove. The extension shows them on your new tab and lets you save to them.

## The short version

- The extension talks to **your Cove address**, the one you type on its options page, and to nothing else, with one opt-in exception: the Weather widget (below).
- No analytics, no tracking, no ads. Nothing is sold or shared.
- It does not read the content of the pages you visit.
- You can erase everything it stores in your browser with **Disconnect** on its options page, or by removing the extension.

## What the extension handles, and why

| What | Why | Where it goes |
| --- | --- | --- |
| Your Cove address and personal token (typed on the options page) | To sign in to your Cove. The token is sent as an `Authorization` header to your Cove address only. | Stored on this device in the extension's storage. Sent only to your Cove address. |
| Your Cove data: groups, links (title, address, icon), Inbox, settings, and the name and email of your account | To draw your new tab and popup. | Fetched from your Cove, and a copy is cached on this device so the new tab opens instantly. |
| The address and title of a page, when you save it (toolbar button, shortcut, or right-click menu) | To save it to your Cove. | Sent to your Cove, only when you save. The extension reads the active tab's address and title at that moment. |
| The addresses of your open tabs | To switch to a link that is already open instead of opening a duplicate. | Read on this device only. Not sent anywhere and not stored. |
| What you type in the new tab search box | To find matches among your own links. | Sent to your Cove. |
| Opening a link from the new tab | So Cove can show your most visited links. | A visit count request is sent to your Cove. |
| Your Focus Mode block list | To block the sites you listed while Focus Mode is on. | Fetched from your Cove about once a minute while the browser runs, and applied on this device as blocking rules. When one of those sites is blocked, the extension shows the Focus Mode page. Nothing is sent. |
| Your look-and-feel choices (background, widgets, layout) and a background picture you choose | To remember how you set up the new tab. | Stored on this device only. |
| A city name, **only if you turn the Weather widget on** (it is off by default) | To show the weather. | The city name goes to Open-Meteo's geocoding service, and the coordinates it returns go to Open-Meteo's forecast service. Open-Meteo's own privacy policy applies. Turn the widget off and nothing more is sent. |

## What it does not do

- It does not read, collect or send the content of web pages.
- It does not keep a browsing history. It never sends the list of your open tabs anywhere.
- It does not use remote code. All of its code ships inside the extension.
- It does not sell data, use it for advertising, or share it with anyone, except the opt-in weather request above.

## Where your Cove data lives

Your links and account details are stored by the Cove service you connect to, not by the extension. For the hosted Cove, your links stay in your account until you delete them in Cove. If you connect to a Cove that someone else runs, that operator decides how it is stored. This policy covers only what the extension does.

## Security

The extension connects over HTTPS. It uses plain HTTP only if you type an `http://` address yourself, or a local or private-network address such as `localhost` for a development server. Your token is sent only to the address you entered. It sits in the extension's storage on your device, which other websites cannot read.

## Your controls

- **Disconnect** (extension options page) removes your token, your Cove address and the cached copy of your Cove data from this browser. Only your new-tab look-and-feel choices stay.
- **Remove the extension** to delete everything it stored.
- **Weather** is off unless you switch it on.
- **Focus Mode** blocks only the sites on the list you keep in Cove, and only while Focus Mode is on there.
- The extension can reach the hosted Cove address (`*.catalystappsail.in`) from the moment you install it. For any other Cove address it asks the browser for access when you connect, and only for that one address.

## Limited use

The extension uses tab and browsing information only to provide the features described above. It does not transfer that information to anyone else, does not use it for advertising, and nobody reads it.

## Changes

If this policy changes, the new version replaces this page and the effective date above changes.

## Contact

Questions or requests: open an issue at https://github.com/dwaipayan-g-6158/Cove/issues
