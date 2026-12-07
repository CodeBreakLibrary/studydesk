# Study Desk (test version 0.12)

A study app that runs in the phone's browser and can be added to the home screen.
Everything a student adds is saved on their own device (guest mode).

## What works
- Classes: add, edit, rename, remove
- Lessons: upload PDF, Word, PowerPoint, Excel, text and image files (50 MB each), or add links.
  PDFs, images and text preview inside the app. Office files are saved or shared to another app.
- Notes: a notes box beside each lesson, class notes, and links to Google Docs
- Calendar: month, week and upcoming views, repeating events, custom event types and colors
- Ask AI: copies a lesson or note with a prompt, then opens ChatGPT, Claude or Gemini
- Google (after setup below): create Docs, Sheets and Slides, attach Drive files, import Classroom
- Tools: shortcuts to Docs, Slides, Sheets, Canva, ChatGPT, Claude, Gemini, plus your own links
- Backup: export and import everything
- Offline use after the first visit

## Not included yet
Reminders, in-app Google Docs editing, syncing of uploaded files.

## Switch on sign-in and sync
In console.firebase.google.com:

1. Create a project, or add Firebase to the existing Google Cloud project.
2. Authentication: enable the Google provider. Under Settings, Authorized domains, add codebreaklibrary.github.io
3. Firestore Database: create it in production mode, region asia-southeast1.
4. In the Rules tab, replace everything with the contents of `firestore.rules`, then Publish.
5. Project settings: register a Web app and copy its config into `firebase` in `public/config.js`.

Text records sync (classes, calendar, notes, lesson titles and links). Files stay on each device.

## Switch on Google
In console.cloud.google.com (your Firebase project works):

1. APIs & Services > Library: enable Google Drive API, Google Picker API and Google Classroom API.
2. Google Auth Platform (OAuth consent screen): choose External, keep it in Testing,
   and add each tester's Google address as a test user.
3. Add these scopes under Data Access: drive.file, drive.readonly (only for "Allow all"), classroom.courses.readonly,
   classroom.coursework.me.readonly, classroom.courseworkmaterials.readonly,
   classroom.announcements.readonly.
4. Clients: create an OAuth client ID of type Web application.
   Authorized JavaScript origin: https://codebreaklibrary.github.io
5. Credentials: create an API key. Restrict it to the website
   https://codebreaklibrary.github.io/* and to the Google Picker API.
6. Put the client ID, API key and project number in `public/config.js`.

School accounts, especially for students under 18, usually need the school's
Google administrator to allow the app first.

Classroom import brings in classes, links to attached files, and due dates.
It does not download the files, and it only reads from Classroom.

## Put it online with GitHub Pages
In the repository, open Settings, then Pages, and set Source to "GitHub Actions".
Every push to `main` then publishes the `public` folder. The address appears on the same Settings page.

## Put it online with Firebase Hosting
You need Node.js and a Firebase project (create one at console.firebase.google.com).

    npm install -g firebase-tools
    firebase login
    cd studydesk
    firebase use --add          # pick your project
    firebase deploy --only hosting

Send students the https address that the last command prints.

## Try it on your computer first

    cd studydesk/public
    python3 -m http.server 8000     # then open http://localhost:8000

Opening index.html by double-clicking will not work fully. Use the command above.

## Feedback button
Put your Google Form link in `public/config.js`.

## Updating
Edit the files and deploy again. If you add a new file, also list it in `public/sw.js`.

## Where the code is
    public/js/store.js     saving, backup, examples
    public/js/sync.js      sign-in and sync
    public/js/classes.js   classes, lessons, notes
    public/js/calendar.js  calendar
    public/js/more.js      tools and settings
    public/vendor/         PDF.js by Mozilla (Apache 2.0 license)

## Before testing with students
- Get your school's approval, and parental consent for anyone under 18.
- Ask students to export a backup now and then. Clearing browser data erases their work.
- On iPhone, they should add the app to the Home Screen before saving anything.
