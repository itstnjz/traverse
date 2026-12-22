# Traverse on iPhone through TestFlight

The iPhone app is a real VPN: it asks for the VPN permission and carries all of the phone's traffic with Xray and Flux. Apple must sign it, so these steps need an Apple account.

1. Join the Apple Developer Program **as an organization**. Apple accepts VPN apps only from organizations (App Review guideline 5.4). It asks for a registered legal entity, a D-U-N-S number and a website.
2. At developer.apple.com > Identifiers, register two App IDs and switch on **Network Extensions** for both: `ac.accountor.traverse` and `ac.accountor.traverse.tunnel`.
3. In App Store Connect > Apps, create a new iOS app with the bundle ID `ac.accountor.traverse`. If the name Traverse is taken, use for example "Traverse by Accountor".
4. In App Store Connect > Users and Access > Integrations, create a team API key with the **Admin** role and download its `.p8` file. Apple lets you download it once.
5. In GitHub > Settings > Secrets and variables > Actions, add:
   - `APPLE_TEAM_ID`: the ten characters under Membership details
   - `APP_STORE_KEY_ID` and `APP_STORE_ISSUER_ID`: shown beside the key
   - `APP_STORE_KEY`: the whole text of the `.p8` file
6. In GitHub > Actions, choose **Send the iPhone app to TestFlight** and press **Run workflow**. Run it again for every new version.
7. In App Store Connect > TestFlight, answer the encryption question, then create an external group and its public link. For the first review Apple needs a contact, a privacy policy address, and a subscription link that works.

Never put the `.p8` file, passwords or subscription links in this repository: it is public.

Builds stop working after 90 days, so upload a new one before then. Apple does not allow TestFlight builds to be given to testers in exchange for payment.

IKEv2 on iPhone is installed as a profile from the subscription page, because it uses the panel's own certificate, which an app cannot make the iPhone trust.
