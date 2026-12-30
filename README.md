# GatherSlot

Group availability polls, date finders, preference rankings, sign-up sheets, booking pages and cascading bookings with no set limit on respondents. The site is static and runs on GitHub Pages. Data is stored in Firebase Firestore.

No account is needed. Respondents open a link and give a name or nickname. An organiser without an account manages each poll with a private link. An account (Google, Microsoft, GitHub or an email address and password) adds notifications, invitations and Zapier, and shows all polls on every device.

## Setting up

### 1. Firebase

In the [Firebase console](https://console.firebase.google.com/project/gatherslot):

1. **Authentication > Sign-in method:** enable **Google**, **Email/Password** and **Anonymous**, and **Microsoft** and **GitHub** as described below. Leave **Email link (passwordless sign-in)** off, because the site does not use it. Anonymous sign-in lets a respondent's browser change its own answer, and lets an organiser set up a poll without an account. Nobody sees a sign-in step.
2. **Authentication > Settings > Authorised domains:** add `gatherslot.github.io`.
3. **Firestore > Rules:** replace everything with the contents of [`firestore.rules`](firestore.rules) and publish. The site cannot read or save anything until this is done. Publish the file again whenever a change to the site also changes it.
4. **Authentication > Settings:** under **Password policy**, require at least 10 characters. Under **User actions**, keep **Email enumeration protection** on. Under **User account linking**, keep **Link accounts that use the same email**.

#### Account emails

The mail script sends the emails for confirming an address and for choosing a new password. Their links open this site. If someone asks a second time, Firebase sends its own plain version at once, and that link opens a Firebase page.

To make the plain versions look better, open **Authentication > Templates** and set the sender name to `GatherSlot`. For **Password reset**, the message can also be replaced with [`emails/password-reset.html`](emails/password-reset.html). Firebase currently refuses some of these changes, and the action URL in particular, on many projects (`EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`). GatherSlot does not need them.

#### Microsoft

1. In the [Microsoft Entra admin centre](https://entra.microsoft.com/), open **App registrations > New registration**. This needs an Azure account.
2. Choose **Any Entra ID Tenant + Personal Microsoft accounts**. Add the **Web** redirect address `https://gatherslot.firebaseapp.com/__/auth/handler`.
3. Copy the **Application (client) ID**. Under **Certificates & secrets**, add a client secret and copy its value.
4. Paste both into **Microsoft** under **Authentication > Sign-in method** in Firebase. The secret belongs only there, never in this repository. It expires, so renew it before the date Microsoft shows.

#### GitHub

1. On GitHub, [register an OAuth app](https://github.com/settings/applications/new). Use `https://gatherslot.github.io/` as homepage and `https://gatherslot.firebaseapp.com/__/auth/handler` as authorization callback URL.
2. Generate a client secret. Paste the client ID and the secret into **GitHub** under **Authentication > Sign-in method** in Firebase. The secret belongs only there.

To hide a way to sign in, set it to `false` under `SIGN_IN` in `js/config.js`.

### 2. GitHub Pages

The site is served at <https://gatherslot.github.io/>. In **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`. GitHub gives this address only to a public repository named `gatherslot.github.io` in the `gatherslot` organisation.

### 3. Email

Everything except email works without this step. Use the Google account that owns the Firebase project, because emails are sent from its address.

1. Open [script.google.com](https://script.google.com/) and start a new project.
2. Replace the contents of `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs).
3. Under **Project Settings**, tick **Show "appsscript.json" manifest file in editor**, then replace that file with [`apps-script/appsscript.json`](apps-script/appsscript.json).
4. Select the function `setup`, click **Run** and approve the permissions. Google warns that the app is unverified, because it is your own private script. The log then shows `Ready.` and the number of emails left today.

The script sends waiting emails every minute. Every five minutes it also handles reminders, closing dates and expired polls. Once a day it updates the usage tracker. It has no public address.

When `Code.gs` changes in this repository, paste the new version over the old one in the Apps Script editor. Do the same with `appsscript.json` if it changed. Save, run `setup` once more and approve any new permission. That renews the schedule and sends nothing twice.

If the log shows a Firestore 403 error, open **Project Settings > Google Cloud Platform (GCP) Project** and set the project number to `155217317460`.

### 4. Usage tracker

The mail script also keeps a private spreadsheet, **GatherSlot usage**, in the Google Drive of the account that runs it. `setup` makes it and logs its address. Each morning it adds the day before: organisers and respondents so far, new people, people active in the last 30 days, answers, emails, and how close the busier of the last two came to its free limit. When that reaches 50%, the script emails the owner, at most once a week.

- Respondents are counted once per browser, when they send an answer. People who only look at a poll are not counted.
- Google shares database figures with a script only if billing is on, so the tracker counts answers instead. About 5 000 a day fit in the free limits, at roughly 10 reads each. This is an estimate. Polls that show answers to respondents use more.
- The exact reads and writes are free to see under [Firestore > Usage](https://console.firebase.google.com/project/gatherslot/firestore/usage).
- The spreadsheet holds totals only, with no names or addresses.

## Answering a poll

People can switch between a list, a week calendar and a grid. All three show the same answers. The grid has a column for each day and a row for each time of day. It is offered for group polls with times on more than one day.

Booking pages and sign-up sheets with limited places update while they are open: a time turns to “Full” as soon as someone takes the last place. The database also refuses a place that is already taken. When an organiser sets or lowers a limit later, the people who answered before keep their places. One browser counts as one person.

An organiser can allow a waiting list. A full time then has a “Join waiting list” button, with the number of people waiting. When a space becomes free, it goes to the first person waiting, or to the person whom the organiser chooses on the page of the poll. Newcomers cannot take it while others wait. The site sends no message about this: people open the link again to see whether they have a space.

In a group poll, the organiser can allow respondents to propose alternatives: a time, a period of days, a weekly time, or dates from a calendar. Everyone with the link can answer a proposal, and results include it. The organiser can add it to the poll, choose it as the final time, or remove it. One browser can propose 20 times.

## Preference rankings

In a preference ranking, people put the times in order, best first. They can add a reason to each time they rank or cannot attend. The organiser chooses how people do this, and can try each way in the editor with example times:

| Layout | How people rank | Suits |
| --- | --- | --- |
| Numbered list | Press the times from best to worst | Any number of times |
| Sortable list | Drag the times into order | Up to about 8 times |
| Ranking board | Press or drag times to numbered places | Up to about 10 times |
| Numbered calendar | Press the times on a week calendar | Polls where the days matter most |
| Top three | Put three times on a podium | Many times |

With five times, a first choice gives 5 points, a second choice 4, and so on. In a top three this is 3, 2 and 1. “Can’t attend” and no preference give no points. Ties go to the time that most people can attend, then to the earliest.

### Allocation

Once people have responded to a preference ranking, the organiser can give each person one of the times. The poll can stay open. Each time can have a number of spaces, or no limit, in which case everyone receives their first choice.

| Method | What it does |
| --- | --- |
| Optimal overall allocation | Keeps everyone as close to their first choice as possible |
| First-choice maximisation | As many first choices as possible, then second choices, and so on |
| Equitable allocation | Keeps the lowest choice that anyone receives as high as possible |
| Order of response | Each person's highest choice that still has space, earliest response first |
| Random order | The same in an order drawn at random |

The first three solve a minimum-cost maximum-flow problem with successive shortest paths (`js/assign.js`). They always give a time to as many people as possible, and differ only in the cost of each choice. The organiser can move people, and they keep that time when the allocation is updated. Respondents see nothing until the organiser confirms. Each respondent then sees only their own time.

## Date finder

People mark whole days as available, maybe or not available on a calendar of at most 184 days. The organiser chooses whether respondents see nothing of others, the number of people for each date, or names. The results combine neighbouring dates with the same answers.

The organiser can enter the number of days needed. The results then rank every period of that length by who is available on all of it, and name the people who are available for part of it. Under each result, the organiser can open a table with a row for each respondent and a column for each day of the week.

## Cascading bookings

For times that depend on other people, such as a presentation that needs a judge and a mentor. There are two or more stages. Each stage offers only the times that the people in earlier stages leave, and respondents mark every time as available, maybe or not available. A maybe stays on offer in the next stage. The organiser then selects the final times.

Under **Maybe answers**, the organiser decides whether maybes count as not yet confirmed, available or not available, for all responses or for one person. The responses themselves stay as they were given. Respondents of the last stage see “Not yet confirmed” at a time that depends on a maybe, without a name, and can put their times in order of preference.

1. Add the possible times and save. Name the categories of each stage on the page of the poll, and open stage 1.
2. Send the link of that stage. Respondents mark their availability. Close the stage and check the responses.
3. Fill in the next stage by typing, by pasting cells or with an `.xlsx` or `.csv` file. Each respondent gets an ID and the people they depend on. The organiser can also let respondents select those people themselves.
4. Open the stage and send the link, or a personal link for each ID. The times on offer follow every change that the organiser makes. Under **Availability**, “Cascade” shows a respondent and everyone they depend on as a row of arrows for each time, and “Table” shows everyone at once. Keep the page of the poll open for a moment after a change, because it works out what each ID opens.
5. Select a final time for each respondent of the last stage, from the times that they and everyone they depend on can attend. The list follows their order of preference. Times with a maybe come last and name those who are not certain. The page warns if someone is needed twice at one time. Respondents see their own final time when they open their link again.

## Calendars

“Add to calendar” appears for a booked, chosen or allocated time. It opens Google Calendar, Outlook.com (also Hotmail), Outlook for work or school, or Yahoo with the event filled in. The calendar file suits Apple and other calendars. An organiser gets the same button with the people invited by email as guests, and their own calendar then sends the invitations. The logos in the menu only name the service. GatherSlot sends nothing, and an event does not change if the poll changes later.

## Display

The button with sliders in the header opens the display settings: the answer colours, with a standard set and one for each type of colour blindness, and a switch for light and dark. The sliders show the colours in use. The first visit is always light, whatever the device uses. Both choices then stay in the browser. The colours are at the top of `css/style.css`. Emails and downloads always use the standard colours.

The colour of a poll is chosen in the editor with the selector in `js/colour.js`, which also takes a hex code. “Preview page” shows the page of respondents with that colour and logo before anything is saved.

## Limits

| Limit | Value |
|---|---|
| Firestore free plan | 50 000 reads, 20 000 writes and 20 000 deletes per day |
| Email from a Gmail account | Google allows 100 recipients per day. GatherSlot adds no cap: longer lists continue the next day, and notifications go first |
| New respondents from one network | Firebase limits new accounts per IP address, by default 100 per hour. Raise it temporarily under Authentication > Settings before a large room answers at once |

## QR codes and links

Under **QR codes and links**, every poll has two cards with a QR code, one for the organiser and one for respondents. The browser draws them (`js/cards.js`) at 100 by 150 mm and saves each as a picture or as a PDF, in which the code and a button open the link. The organiser can add a date to respond by, which does not close the poll. The links can also be emailed to the organiser, opened in WhatsApp, passed to the share menu of the device or copied as text. WhatsApp needs no account or key, because the button is an ordinary `wa.me` link.

## Privacy

The page “Privacy and use” on the site explains this to users in plain language, with the purpose of the site, its limits, the use of AI and where to report a problem. Keep that page and its date up to date when a change affects what is stored or who can see it. The text is in `js/app.js`.

- Whoever manages the Firebase project can technically open everything that is stored, except passwords. Emails that the script sends can remain in the Google account that runs it.
- Poll links hold a 22-character random id. The database refuses to list polls to anyone but their organiser.
- Answers are hidden from other respondents unless the organiser shows them. This is enforced in `firestore.rules`, not only in the page.
- Organisers with an account must have a confirmed email address before they can save a poll or have emails sent. Google confirms it itself. `firestore.rules` enforces this.
- A poll without an account has a private link with a random secret of 32 characters. A browser shows the secret once, the database compares it, and that browser can then manage the poll. Respondents and other visitors cannot read the secret. The page removes it from the address bar after opening.
- Whoever has the private link has full control of the poll. If it is lost and the browser is cleared, the poll cannot be recovered in the site. It is still deleted 90 days after its last date.
- A poll without an account sends no invitations or notifications, because there is no confirmed address. `firestore.rules` enforces this. The one exception is an email with the links of the poll, which organisers can have sent to an address they enter. It holds no text written by the organiser. The mail script deletes the address from the database afterwards and sends at most three of these emails a day to one address or about one poll, and 30 in total (`LINKS` in `Code.gs`). It counts them with a scrambled form of the address, which it deletes after a few days. An organiser who signs in can add the poll to the account, which ends the private link in every browser.
- The usage tracker counts organisers without an account as respondents, because both have only a random identifier.
- Organisers can add a second way to sign in under **My account > Profile**. All ways open the same account.
- Every email to an invited person has a link that stops further emails about that poll. The mail script skips anyone who used it.
- In a date finder that shows numbers, the names and comments of others are not sent to the page. Numbers come from separate documents without names.
- In cascading bookings, an ID opens one document whose name is a hash of the ID. Only the organiser can list these documents or read the table of names and IDs. Automatic IDs have eight random characters. An organiser's own IDs, such as student numbers, can be guessed, so the page then shows no name.
- A response made with an ID can be opened only in the browser that sent it. The organiser can clear it.
- A waiting list shows respondents only how many people wait. The database entry holds a random id and the time of joining, without a name.
- Proposed alternatives are readable by everyone with the link, with the name of the person who made them and their comment on it, also if answers are hidden. Respondents are told about this before they submit.
- Names and times of earlier respondents are readable only while a stage is open in which people select who must be present. Respondents are told about this before they submit.
- An uploaded spreadsheet is read in the browser and is not stored. An allocation is readable only by the organiser, and each confirmed time only by its respondent.
- Invited email addresses are readable only by the organiser and the mail script.
- Respondents can delete their own response while a poll is open, as `firestore.rules` allows. Organisers can download the Excel files of all their polls in one zip file and delete their account under **My account > Profile**.
- Polls are deleted 90 days after their last date or closing date. The mail script does this, so step 3 is needed for it.
- The Firebase values in `js/config.js` are public identifiers, not secrets. Never commit a service account key.

## Font

Atkinson Hyperlegible Next, under the SIL Open Font License. The licence is in `fonts/`.
