# GatherSlot

Group availability polls, sign-up sheets and booking pages with no limit on respondents. The site is static and runs on GitHub Pages. Data is stored in Firebase Firestore.

Organisers sign in with Google. Respondents open a link and give a name, without an account.

## Setting up

### 1. Firebase

In the [Firebase console](https://console.firebase.google.com/project/gatherslot):

1. **Authentication > Sign-in method:** enable **Google** and **Anonymous**. Anonymous sign-in lets a respondent's browser change its own answer. Nobody sees a sign-in step.
2. **Authentication > Settings > Authorised domains:** add `gatherslot.github.io` (and `kurtmarais.github.io` if the site is also used there).
3. **Firestore > Rules:** replace everything with the contents of [`firestore.rules`](firestore.rules) and publish. The site cannot read or save anything until this is done.

### 2. GitHub Pages

GitHub ties each `name.github.io` address to the account or organisation called `name`. To use `https://gatherslot.github.io/`:

1. Set up a free [organisation](https://github.com/account/organizations/new?plan=free) called `gatherslot`.
2. In this repository, open **Settings > General > Danger Zone > Transfer** and move it to that organisation.
3. Rename the repository to `gatherslot.github.io`.
4. Under **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.

Without steps 1 to 3 the site appears at `https://kurtmarais.github.io/gatherslot/`. It works at either address, and poll links always use the address the site is opened at.

### 3. Email

Everything except email works without this step. Use the Google account that owns the Firebase project, because emails are sent from its address.

1. Open [script.google.com](https://script.google.com/) and start a new project.
2. Replace the contents of `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs).
3. Under **Project Settings**, tick **Show "appsscript.json" manifest file in editor**, then replace that file with [`apps-script/appsscript.json`](apps-script/appsscript.json).
4. Select the function `setup`, click **Run** and approve the permissions. Google warns that the app is unverified, because it is your own private script.

The script checks for work every five minutes. It has no public address.

If the log shows a Firestore 403 error, open **Project Settings > Google Cloud Platform (GCP) Project** and set the project number to `155217317460`.

## Limits

| Limit | Value |
|---|---|
| Firestore free plan | 50 000 reads, 20 000 writes and 20 000 deletes per day |
| Email from a Gmail account | Google allows 100 recipients per day. GatherSlot adds no cap: longer lists continue the next day, and notifications go first |
| New respondents from one network | Firebase limits new accounts per IP address, by default 100 per hour. Raise it temporarily under Authentication > Settings before a large room answers at once |

## Privacy

- Poll links hold a 22-character random id. The database refuses to list polls to anyone but their organiser.
- Answers are hidden from other respondents unless the organiser shows them. This is enforced in `firestore.rules`, not only in the page.
- Invited email addresses are readable only by the organiser and the mail script.
- Polls are deleted 90 days after their last date or deadline. The mail script does this, so step 3 is needed for it.
- The Firebase values in `js/config.js` are public identifiers, not secrets. Never commit a service account key.

## Fonts

[Reyk](https://github.com/nwah/Reyk) by Noah Burney for the site title and STIX Two Text for everything else, both under the SIL Open Font License. The licences are in `fonts/`.

## Development

There is no build step. The bundles in `vendor/` are regenerated with `npm run vendor`.

```
npm install
npm test                 # slot logic, exports and calendar files
npm run test:emulator    # access rules, mail script and full browser run (needs Java 21)
```
