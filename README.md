# ClassroomSeatplan — installable offline web app

This is an installable web app (PWA) for desktop and Android. It stores class sections, student names, seats, optional pictures, subjects, and attendance in the browser's local IndexedDB database and caches the app files for offline use. Students can be entered in an in-app spreadsheet, with optional pictures per row, one at a time, or pasted in batches from Excel. The seating plan shows each student's attendance for the selected date and lets the teacher mark Present or Absent directly on each occupied seat. Each section has its own roster, seating plan, and attendance history. The seating plan has two five-column, five-row seating blocks (50 seats total), an aisle, and front-of-room furniture. The first open needs an internet connection; after the app is installed and has loaded once, its main features work offline.

## Put it online

PWAs need a secure website address (HTTPS) for installation and offline caching. Publish the entire `classroom-pwa` folder to a static hosting service that gives you an HTTPS URL. For example, on GitHub Pages, create a repository, upload these files, then enable Pages in the repository settings. A static hosting service such as Netlify or Cloudflare Pages also works. Keep the files together in the same folder path.

## Install on Android

1. Open the HTTPS address in Chrome while online.
2. Wait for the page to finish loading once.
3. Tap **Install app** if it appears, or open Chrome's ⋮ menu and choose **Install app** or **Add to Home screen**.
4. Open ClassroomSeatplan from the home screen. It can then be used offline.

## Install on a computer

Open the HTTPS address in Chrome or Edge, then use the install icon in the address bar or the browser menu's **Install app** option. The app opens in its own window and works offline after the first load.

## Notes

- A student's picture and subject are optional. Student names must be unique. Seats are assigned automatically by last name A–Z.
- The seating map pairs letter groups from top to bottom: J/I, G/H, E/F, C/D, and A/B. Seats 1–5 run left to right within each group. Other seat labels remain visible in an unplaced list.
- Add sections with the section form, then switch between them with the section menu. You can delete the selected section; that also deletes its students and attendance history. Keep at least one section.
- For Excel bulk entry, copy rows in the order Name, Subject, paste them into the quick-add box, preview, and add valid rows. Pictures can be added individually afterward.
- The in-app student spreadsheet has Name, Subject, and Picture columns. Add as many rows as needed, select optional pictures, fill them in, and save them together. Seats are arranged by last name when saved.
- Data is stored only in the current browser on the current device. It is not synced between a teacher's phone and computer. Use the same device/browser to see its records.
- Clearing browser site data can erase the roster and attendance. This version does not include export/backup yet.
- No account or server database is used.
