# Study Desk (test version 0.1)

A study app that runs in the phone's browser and can be added to the home screen.
Everything a student adds is saved on their own device (guest mode).

## What works
- Classes: add, edit, rename, remove
- Lessons: upload PDF, Word, PowerPoint, Excel, text and image files (50 MB each), or add links.
  PDFs, images and text preview inside the app. Office files are saved or shared to another app.
- Notes: a notes box beside each lesson, class notes, and links to Google Docs
- Calendar: month, week and upcoming views, repeating events, custom event types and colors
- Tools: shortcuts to Docs, Slides, Sheets, Canva, ChatGPT, Claude, Gemini, plus your own links
- Backup: export and import everything
- Offline use after the first visit

## Not included yet
Firebase sign-in, sync between devices, reminders, in-app Google Docs editing.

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
    public/js/store.js     saving, backup, examples (add Firebase sync here)
    public/js/classes.js   classes, lessons, notes
    public/js/calendar.js  calendar
    public/js/more.js      tools and settings
    public/vendor/         PDF.js by Mozilla (Apache 2.0 license)

## Before testing with students
- Get your school's approval, and parental consent for anyone under 18.
- Ask students to export a backup now and then. Clearing browser data erases their work.
- On iPhone, they should add the app to the Home Screen before saving anything.
