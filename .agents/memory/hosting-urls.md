# Hosting URLs

- Development: https://cove.development.catalystappsail.in (`APP_HOST=cove.development.catalystappsail.in`)
- Production: https://cove.catalystappsail.in (`APP_HOST=cove.catalystappsail.in`, ZAID `50048869152`)
- The old `cove-50048824983.*` hosts are replaced by these. Deploy config: `node scripts/write-app-config.mjs cove.development.catalystappsail.in`.
- Production settings are edited in the console (Environment Variables → Production); Development deploys overwrite only Development.
