# Microsoft Edge Add-ons submission guide

Everything below is copy-paste for the Partner Center forms. Cost: **free** (Microsoft charges no registration or publishing fee). Nothing here has been submitted; you press the buttons.

Images are in `C:\LABS\TESTING\Zoho-Code-Workspace\Cove-edge-assets\` (kept outside the repo): `logo-300.png` and `screenshot-1` to `screenshot-5` (1280x800). `screenshot-4` is the real popup placed over a real new tab.

## 0. Before you start

- Use a **personal Microsoft account** (a GitHub sign-in also creates one). Work or school accounts are not accepted, so do not use your company login.
- Choose **Individual** when asked for the account type. It cannot be changed later.
- The publisher name you enter is shown on the listing. Pick one you are happy to have public.
- Package to upload: `cove-extension.zip` from the **1.3.2 or later** GitHub release (1.3.2 removes a Google Fonts request that Edge's rules forbid). Upload it as it is.

## 1. Create the developer account

1. Go to https://partner.microsoft.com/dashboard/microsoftedge/public/login and sign in with the personal account.
2. Fill in the registration form (country, **Individual**, publisher display name, contact details), accept the agreement, click **Finish**.
3. Wait for the confirmation email. Individual accounts have the shorter verification.

## 2. New submission: Package, Availability, Properties

| Field | Value |
| --- | --- |
| Package | `cove-extension.zip` (1.3.2 or later) |
| Visibility | **Hidden** (not searchable; anyone with the listing link can install it) |
| Markets | All markets (or narrow them) |
| Category | Productivity |
| Website | https://github.com/dwaipayan-g-6158/Cove |
| Support contact | https://github.com/dwaipayan-g-6158/Cove/issues |
| Mature content | No |

## 3. Privacy tab

**Single purpose description**

> Cove connects the browser to the user's own Cove bookmark library: it shows their speed dial on the new tab, saves pages to Cove, and applies the user's Cove Focus Mode block list.

**Permission justifications** (one box per permission)

- `storage`: Keeps the Cove address and personal token the user enters, a cached copy of their Cove data so the new tab opens instantly, and their new-tab settings. All stays on the device.
- `tabs`: Reads the addresses of open tabs so that opening a link that is already open switches to that tab instead of duplicating it, and reads the active tab's address and title when the user saves a page. Open-tab addresses are used locally and never sent anywhere.
- `contextMenus`: Adds the "Save page to Cove" and "Save link to Cove" right-click items.
- `alarms`: A once-a-minute alarm wakes the background worker to refresh the user's Focus Mode block list from Cove.
- `declarativeNetRequest`: Applies the user's Focus Mode list as block rules for main-frame and sub-frame requests to the sites they listed. It does not read page content.
- `webNavigation`: Detects when a navigation was stopped by a Focus Mode rule (error `ERR_BLOCKED_BY_CLIENT`) so the extension can show its own Focus Mode page instead of the browser's error page.
- Host permission `https://*.catalystappsail.in/*`: Address of the hosted Cove service the extension talks to by default.
- Optional host permissions `http://*/*`, `https://*/*`: Never granted at install. When the user connects a Cove address on the options page, the extension asks the browser for access to that single address, because Cove can also run on the user's own server.
- New tab override (`chrome_url_overrides`): The new tab page shows the user's Cove speed dial. This is the extension's main feature and is stated in the listing.

**Remote code:** No, I am not using remote code.

**Data usage** (tick what applies; wording in the portal may differ a little)

- Personally identifiable information: yes (the name and email of the user's own Cove account are read from Cove and shown).
- Authentication information: yes (the personal token).
- Web history: yes (addresses of pages the user saves, and counts of links opened from the new tab).
- User activity: yes (the text typed in the new tab search box, sent to the user's Cove to find matches).
- Website content: yes (titles of pages the user saves).
- Location: yes, **opt-in only** (a city name typed for the optional Weather widget).
- Not collected: health, financial and payment information, personal communications.

**Certifications:** tick all of them (data is not sold, not used for anything unrelated to the single purpose, not used for creditworthiness or lending).

**Privacy policy URL**

```
https://github.com/dwaipayan-g-6158/Cove/blob/main/PRIVACY.md
```

This only works after the PR that adds `PRIVACY.md` is merged to `main`. Open the link in a private window to confirm before submitting.

## 4. Store listing (English)

**Name:** Cove

**Short description** (comes from the manifest, 125 characters):

> Your Cove speed dial on every new tab. Save pages in one click, switch to tabs you already have open, and keep Focus Mode on.

**Description** (the policy requires the new tab change to be stated):

```
Cove puts your Cove speed dial on every new tab.

Cove is a private bookmark home. Your links live in your Cove account; this extension brings them into the browser.

- New tab speed dial: your groups and tiles, a clock and greeting, search across your own links, and small widgets for recently added links, a forgotten link picked daily, and your week at a glance.
- Save in one click: use the toolbar button, press Alt+Shift+S, or right-click a page or link and choose "Save page to Cove" or "Save link to Cove". Pick a group, or leave it in your Inbox to sort later.
- Switch to tabs you already have open: open a link that is already in a tab and Cove takes you there instead of opening a duplicate. Ctrl/Cmd-click still opens a background tab.
- Focus Mode: block the sites on your Focus Mode list while it is on, with a calm page instead of an error.
- Calm backgrounds: slow, quiet animated scenes (Mist, Tide, Ripples, Fireflies), or pick a colour, a sample or your own picture. Group tabs scroll on a single row, however many groups you have.

THIS EXTENSION CHANGES YOUR NEW TAB PAGE. Installing Cove replaces the Microsoft Edge new tab page with the Cove new tab. Remove the extension to get the default page back.

You need a Cove account. Open the extension's options page, enter your Cove address and a personal token (Cove > Settings > Extension and tokens), and you are connected.

Privacy: Cove talks only to the Cove address you connect. The optional Weather widget (off by default) also asks Open-Meteo for the weather in the city you type. No ads, no analytics, no tracking, no remote code. The extension does not read the content of the pages you visit. Full policy: https://github.com/dwaipayan-g-6158/Cove/blob/main/PRIVACY.md
```

**Logo:** `logo-300.png`

**Screenshots** (upload in this order):

1. `screenshot-1-new-tab.png`: Your speed dial on every new tab
2. `screenshot-2-calm-tide.png`: Calm, quiet animated backgrounds
3. `screenshot-3-customize.png`: Customise the background, widgets and tiles
4. `screenshot-4-save-popup.png`: Save the page you are on in one click
5. `screenshot-5-focus-mode.png`: Focus Mode shows a calm page instead of an error

**Search terms** (up to 7 terms): speed dial, new tab, bookmarks, focus mode, save pages, tab switcher, calm background

## 5. Notes for certification

Edge's rules say a reviewer must be able to test everything and that any server must be up during review. Cove only allows sign-in from one company email domain, so a reviewer cannot sign up themselves. Give them a ready-made account. **Fill the three placeholders first**, and revoke the token after review.

```
Cove is a private bookmark service; its sign-in is limited to one company email domain, so a public sign-up is not possible. A ready-made test account is provided.

Server address: <<SERVER URL OF A COVE THAT STAYS UP DURING REVIEW>>
Personal token: <<REVIEW TOKEN FROM THAT ACCOUNT, cove_...>>

1. Install the extension. Its options page opens.
2. Enter the server address and the token above, then click Connect.
3. Open a new tab. It shows the test account's groups and links (the new tab override is the main feature).
4. Click the toolbar button on any normal web page, then Save to Cove. A check mark appears on the icon.
5. Focus Mode: the test account has Focus Mode on with <<EXAMPLE SITE>> on its list. Visiting that site shows the Cove Focus Mode page instead of the site.
6. Customize (the sliders icon on the new tab): Calm backgrounds, widgets, tile layout.

The extension talks only to the Cove address above. The Weather widget (off by default) also calls Open-Meteo for a typed city. There is no remote code and no analytics. Permissions are explained on the Privacy tab.
```

The account behind the token should be a throwaway: three or four groups with a few harmless links, and Focus Mode set up as in step 5. Do not use your own account.

## 6. After you submit

- Review can take up to seven business days. The listing URL appears once it is approved.
- With Hidden visibility you install it from that link, and you can share the link with anyone else who needs it.
- You will have a new extension ID, so connect once on the options page. Developer mode can stay off.
- **Updates:** upload the new `cove-extension.zip` as a new submission in Partner Center for each release (the version number must go up). Edge then updates installed copies by itself.

## 7. What is most likely to hold it up

1. **Reviewer cannot sign in.** The biggest risk. Fix: the working test account and token in section 5.
2. **New tab override.** Allowed if clearly disclosed, which the description does.
3. **Permissions.** `tabs`, `webNavigation` and the optional all-sites host permission get the most attention. The justifications above say exactly what each is for.
4. **Publisher identity.** The listing is under your personal publisher name. Cove is described as a private service without naming your employer.
