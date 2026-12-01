const DB_NAME = 'classroom-seats';
const DB_VERSION = 2;
let db;
let pendingBulk = [];
const $ = (selector) => document.querySelector(selector);
const today = new Date();
const localISO = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const SECTION_KEY = 'classroom-active-section';
const SORT_KEY = 'classroom-roster-sort';
let activeSectionId = Number(localStorage.getItem(SECTION_KEY)) || null;
let sortBySurname = localStorage.getItem(SORT_KEY) === 'surname';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const database = request.result;
      let students, attendance;
      if (event.oldVersion < 1) {
        students = database.createObjectStore('students', {keyPath:'id', autoIncrement:true});
        attendance = database.createObjectStore('attendance', {keyPath:'key'});
        attendance.createIndex('day', 'day');
        attendance.createIndex('studentId', 'studentId');
      } else {
        students = request.transaction.objectStore('students');
      }
      if (event.oldVersion < 2) {
        const sections = database.createObjectStore('sections', {keyPath:'id', autoIncrement:true});
        sections.createIndex('name', 'name', {unique:true});
        if (students.indexNames.contains('name')) students.deleteIndex('name');
        if (students.indexNames.contains('seat')) students.deleteIndex('seat');
        students.createIndex('section_name', ['sectionId','name'], {unique:true});
        students.createIndex('section_seat', ['sectionId','seat'], {unique:true});
        const addDefault = sections.add({name:'Section A'});
        addDefault.onsuccess = () => {
          const cursorRequest = students.openCursor();
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) return;
            cursor.update({...cursor.value, sectionId:addDefault.result});
            cursor.continue();
          };
        };
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function all(store) { return new Promise((resolve,reject)=>{const r=db.transaction(store).objectStore(store).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}); }
function write(store, value, method='put') { return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store)[method](value);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);}); }
function writeMany(store, values) { return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite'),objectStore=tx.objectStore(store);for(const value of values)objectStore.add(value);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);}); }
function removeStudent(id) { return new Promise((resolve,reject)=>{const tx=db.transaction(['students','attendance'],'readwrite');tx.objectStore('students').delete(id);const req=tx.objectStore('attendance').index('studentId').openCursor(IDBKeyRange.only(id));req.onsuccess=()=>{const c=req.result;if(c){c.delete();c.continue();}};tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);}); }
const esc = (s) => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function lastName(name) {
  const value=String(name||'').trim();
  if(value.includes(','))return value.split(',')[0].trim();
  const words=value.split(/\s+/).filter(Boolean);
  return words.at(-1)||'';
}
const sortRoster = (items) => items.sort((a,b)=>sortBySurname
  ? lastName(a.name).localeCompare(lastName(b.name),undefined,{sensitivity:'base'})||a.name.localeCompare(b.name,undefined,{sensitivity:'base'})
  : a.seat.localeCompare(b.seat,undefined,{numeric:true,sensitivity:'base'}));
function imageAsDataUrl(file) {
  if (!file) return Promise.resolve('');
  return new Promise((resolve,reject)=>{
    const reader=new FileReader(); reader.onerror=()=>reject(reader.error);
    reader.onload=async()=>{try{const image=await createImageBitmap(file);const scale=Math.min(1,480/Math.max(image.width,image.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);image.close();resolve(canvas.toDataURL('image/jpeg',0.78));}catch(error){reject(error);}};
    reader.readAsArrayBuffer(file);
  });
}
function studentDetails(student) {
  const parts=[]; if(student.subject)parts.push(`Subject: ${esc(student.subject)}`);if(student.grade)parts.push(`Grade: ${esc(student.grade)}`);
  return parts.length?`<span class="seat-label">${parts.join(' · ')}</span>`:'';
}
function portrait(student) { return student.picture?`<img class="portrait" src="${student.picture}" alt="Picture of ${esc(student.name)}">`:'<span class="portrait placeholder" aria-hidden="true">👤</span>'; }
function addSheetRow(values={}) {
  const row=document.createElement('tr');
  for (const [field,placeholder] of [['name','Student name'],['seat','Seat'],['subject','Subject'],['grade','Grade']]) {
    const cell=document.createElement('td'),input=document.createElement('input');
    input.className=`sheet-${field}`;input.setAttribute('aria-label',placeholder);input.placeholder=placeholder;input.value=values[field]||'';cell.append(input);row.append(cell);
  }
  const pictureCell=document.createElement('td'),pictureInput=document.createElement('input'),preview=document.createElement('img');
  pictureInput.type='file';pictureInput.accept='image/*';pictureInput.className='sheet-picture';pictureInput.setAttribute('aria-label','Optional student picture');
  preview.className='sheet-picture-preview';preview.alt='Selected student picture preview';preview.hidden=true;
  pictureInput.addEventListener('change',()=>{if(pictureInput.dataset.previewUrl)URL.revokeObjectURL(pictureInput.dataset.previewUrl);const file=pictureInput.files[0];if(!file){preview.hidden=true;return;}const url=URL.createObjectURL(file);pictureInput.dataset.previewUrl=url;preview.src=url;preview.hidden=false;});
  pictureCell.className='sheet-picture-cell';pictureCell.append(pictureInput,preview);row.append(pictureCell);
  const actions=document.createElement('td'),remove=document.createElement('button');
  remove.type='button';remove.className='row-remove';remove.dataset.removeSheetRow='';remove.setAttribute('aria-label','Remove this row');remove.textContent='×';actions.append(remove);row.append(actions);
  $('#sheet-rows').append(row);
}
function resetSheetRows(count=5) { $('#sheet-rows').querySelectorAll('.sheet-picture').forEach(input=>{if(input.dataset.previewUrl)URL.revokeObjectURL(input.dataset.previewUrl);});$('#sheet-rows').replaceChildren();for(let i=0;i<count;i++)addSheetRow(); }

function parseCsv(text) {
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const char=text[i];
    if(quoted){if(char==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(char==='"')quoted=false;else cell+=char;}
    else if(char==='"')quoted=true;
    else if(char===','){row.push(cell);cell='';}
    else if(char==='\n'||char==='\r'){if(char==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(value=>value.trim()))rows.push(row);row=[];cell='';}
    else cell+=char;
  }
  row.push(cell);if(row.some(value=>value.trim()))rows.push(row);
  return rows;
}
function parseXml(text) {
  const document=new DOMParser().parseFromString(text,'application/xml');
  if(document.querySelector('parsererror'))throw new Error('The Excel workbook contains invalid XML.');
  return document;
}
function zipPath(path) {
  const parts=[];
  for(const part of path.replace(/\\/g,'/').split('/')){if(!part||part==='.')continue;if(part==='..')parts.pop();else parts.push(part);}
  return parts.join('/');
}
async function readZipEntries(file) {
  const buffer=await file.arrayBuffer(),view=new DataView(buffer),bytes=new Uint8Array(buffer),decoder=new TextDecoder();
  let end=-1;for(let i=Math.max(0,buffer.byteLength-65557);i<=buffer.byteLength-22;i++)if(view.getUint32(i,true)===0x06054b50)end=i;
  if(end<0)throw new Error('That file is not a readable .xlsx workbook.');
  const entryCount=view.getUint16(end+10,true),centralOffset=view.getUint32(end+16,true),entries=new Map();let cursor=centralOffset;
  for(let i=0;i<entryCount;i++){
    if(view.getUint32(cursor,true)!==0x02014b50)throw new Error('The Excel workbook could not be read.');
    const method=view.getUint16(cursor+10,true),compressedSize=view.getUint32(cursor+20,true),nameLength=view.getUint16(cursor+28,true),extraLength=view.getUint16(cursor+30,true),commentLength=view.getUint16(cursor+32,true),localOffset=view.getUint32(cursor+42,true);
    const name=decoder.decode(bytes.slice(cursor+46,cursor+46+nameLength));entries.set(name,{method,compressedSize,localOffset});cursor+=46+nameLength+extraLength+commentLength;
  }
  return async path=>{
    const entry=entries.get(path);if(!entry)return null;
    const offset=entry.localOffset;if(view.getUint32(offset,true)!==0x04034b50)throw new Error('The Excel workbook could not be opened.');
    const nameLength=view.getUint16(offset+26,true),extraLength=view.getUint16(offset+28,true),start=offset+30+nameLength+extraLength,data=bytes.slice(start,start+entry.compressedSize);
    if(entry.method===0)return decoder.decode(data);
    if(entry.method!==8||typeof DecompressionStream==='undefined')throw new Error('This browser cannot unpack this Excel file. Save it as CSV in Excel and import the CSV instead.');
    try{return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();}
    catch(error){throw new Error('This Excel file could not be unpacked. Save it as CSV in Excel and import the CSV instead.');}
  };
}
async function readXlsxRows(file) {
  const readEntry=await readZipEntries(file);
  const workbookText=await readEntry('xl/workbook.xml');
  let sheetPath='xl/worksheets/sheet1.xml';
  if(workbookText){
    const workbook=parseXml(workbookText),firstSheet=workbook.getElementsByTagName('sheet')[0];
    if(firstSheet){const relationId=firstSheet.getAttribute('r:id')||firstSheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'),relsText=await readEntry('xl/_rels/workbook.xml.rels');
      if(relsText&&relationId){const rels=parseXml(relsText),relation=[...rels.getElementsByTagName('Relationship')].find(item=>item.getAttribute('Id')===relationId);if(relation)sheetPath=zipPath(relation.getAttribute('Target').startsWith('/')?relation.getAttribute('Target').slice(1):`xl/${relation.getAttribute('Target')}`);}
    }
  }
  const sheetText=await readEntry(sheetPath);if(!sheetText)throw new Error('No worksheet was found in that Excel file.');
  const sharedText=await readEntry('xl/sharedStrings.xml'),shared=sharedText?[...parseXml(sharedText).getElementsByTagName('si')].map(item=>[...item.getElementsByTagName('t')].map(node=>node.textContent).join('')):[];
  const sheet=parseXml(sheetText),rows=[];
  for(const rowNode of sheet.getElementsByTagName('row')){
    const cells=[];
    for(const cell of rowNode.getElementsByTagName('c')){
      const letters=(cell.getAttribute('r').match(/[A-Z]+/i)||['A'])[0].toUpperCase();let column=0;for(const letter of letters)column=column*26+letter.charCodeAt(0)-64;column--;
      const type=cell.getAttribute('t');let value='';
      if(type==='inlineStr')value=[...cell.getElementsByTagName('t')].map(node=>node.textContent).join('');
      else {const node=cell.getElementsByTagName('v')[0];value=node?.textContent||'';if(type==='s')value=shared[Number(value)]||'';}
      cells[column]=String(value);
    }
    rows.push(cells.map(value=>value||''));
  }
  return rows;
}
function studentRowsFromGrid(grid) {
  if(!grid.length)return [];
  const normalize=value=>String(value||'').replace(/^\uFEFF/,'').toLocaleLowerCase().replace(/[^a-z0-9]/g,'');
  const first=grid[0].map(normalize),find=aliases=>first.findIndex(value=>aliases.includes(value));
  const nameColumn=find(['name','student','studentname','fullname','nameofstudent']),firstColumn=find(['firstname','givenname']),lastColumn=find(['lastname','surname','familyname']);
  const hasHeaders=nameColumn>=0||(firstColumn>=0&&lastColumn>=0),header=hasHeaders?first:null,body=hasHeaders?grid.slice(1):grid;
  const index=(aliases)=>header?header.findIndex(value=>aliases.includes(value)):-1;
  const seatColumn=index(['seat','seatlabel','seatnumber']),subjectColumn=index(['subject']),gradeColumn=index(['grade']);
  const mappedName=index(['name','student','studentname','fullname','nameofstudent']),mappedFirst=index(['firstname','givenname']),mappedLast=index(['lastname','surname','familyname']);
  return body.map(row=>{
    const name=hasHeaders?(mappedName>=0?row[mappedName]||'':[row[mappedFirst]||'',row[mappedLast]||''].filter(Boolean).join(' ')):row[0]||'';
    return {name:String(name).trim(),seat:hasHeaders?(seatColumn>=0?String(row[seatColumn]||'').trim():''):String(row[1]||'').trim(),subject:hasHeaders?(subjectColumn>=0?String(row[subjectColumn]||'').trim():''):String(row[2]||'').trim(),grade:hasHeaders?(gradeColumn>=0?String(row[gradeColumn]||'').trim():''):String(row[3]||'').trim()};
  }).filter(row=>row.name);
}
function assignMissingSeats(rows,existing) {
  const taken=new Set(existing.map(student=>String(student.seat).trim().toLocaleLowerCase()));
  const labels=['A','B','C','D','E','G','H','I','J','K'].flatMap(letter=>[1,2,3,4,5].map(number=>`${letter}${number}`));let extra=1;
  return rows.map(row=>{let seat=row.seat;if(!seat){seat=labels.find(label=>!taken.has(label.toLocaleLowerCase()));if(!seat){while(taken.has(`S${extra}`.toLocaleLowerCase()))extra++;seat=`S${extra++}`;}}taken.add(seat.toLocaleLowerCase());return {...row,seat};});
}

async function sectionStudents() { return sortRoster((await all('students')).filter(student=>Number(student.sectionId)===activeSectionId)); }
async function renderSectionControls() {
  let sections=await all('sections');
  if (!sections.length) {
    await write('sections',{name:'Section A'},'add');
    sections=await all('sections');
  }
  if (!sections.some(section=>section.id===activeSectionId)) activeSectionId=sections[0].id;
  localStorage.setItem(SECTION_KEY,String(activeSectionId));
  $('#section-select').innerHTML=sections.map(section=>`<option value="${section.id}">${esc(section.name)}</option>`).join('');
  $('#section-select').value=String(activeSectionId);
  const active=sections.find(section=>section.id===activeSectionId);
  $('#section-heading').textContent=active?.name||'Section A';
}
async function render() { await renderSectionControls(); await Promise.all([renderPlan(),renderRoster(),renderSeating(),renderHistory()]); }
async function renderPlan() {
  const date = $('#attendance-date').value; const roster=await sectionStudents(); const ids=new Set(roster.map(student=>student.id)); const records=(await all('attendance')).filter(a=>a.day===date&&ids.has(a.studentId));
  const byId=new Map(records.map(a=>[a.studentId,a.status]));
  const present=roster.filter(s=>byId.get(s.id)==='Present').length;
  const absent=roster.filter(s=>byId.get(s.id)==='Absent').length;
  $('#total-count').textContent=roster.length;
  $('#present-count').textContent=present;
  $('#absent-count').textContent=absent;
  $('#unmarked-count').textContent=Math.max(0,roster.length-present-absent);
  $('#plan').innerHTML=roster.length?roster.map(s=>{const status=byId.get(s.id);return `<article class="student-card">${portrait(s)}<div class="student-info"><span class="student-name">${esc(s.name)}</span><span class="seat-label">Seat ${esc(s.seat)} · <span class="status ${status||''}">${status||'Not marked'}</span></span>${studentDetails(s)}</div><div class="attendance-actions"><button data-mark="Present" data-id="${s.id}" class="${status==='Present'?'selected':''}">Present</button><button data-mark="Absent" data-id="${s.id}" class="absent ${status==='Absent'?'selected':''}">Absent</button></div></article>`}).join(''):'<div class="empty">Add students in the Students section to start.</div>';
}
async function renderRoster() {
  const roster=await sectionStudents();
  $('#sort-surname').textContent=sortBySurname?'Sort by seat':'Sort by last name A–Z';
  $('#roster').innerHTML=roster.length?roster.map(s=>`<article class="student-card">${portrait(s)}<div class="student-info"><span class="student-name">${esc(s.name)}</span><span class="seat-label">Seat ${esc(s.seat)}</span>${studentDetails(s)}</div><div class="attendance-actions"><button class="secondary" data-edit="${s.id}" data-seat="${esc(s.seat)}">Change seat</button><button class="absent" data-delete="${s.id}" data-name="${esc(s.name)}">Remove</button></div></article>`).join(''):'<div class="empty">No students yet. Add the first student above.</div>';
}
function seatCard(seat, student, status) {
  if (!student) return `<article class="map-seat empty-seat"><span class="seat-number">${seat}</span><span class="empty-seat-mark" aria-hidden="true">＋</span><span class="seat-name">Empty seat</span></article>`;
  const label=status||'Not marked',statusClass=status==='Present'?'present':status==='Absent'?'absent':'unmarked';
  return `<article class="map-seat occupied-seat"><span class="seat-number">${seat}</span>${portrait(student)}<span class="seat-name" title="${esc(student.name)}">${esc(student.name)}</span><span class="map-status ${statusClass}">${label}</span><div class="map-attendance-actions"><button type="button" data-seat-mark="Present" data-id="${student.id}" aria-label="Mark ${esc(student.name)} present" title="Mark present" class="${status==='Present'?'selected':''}">Present</button><button type="button" data-seat-mark="Absent" data-id="${student.id}" aria-label="Mark ${esc(student.name)} absent" title="Mark absent" class="absent ${status==='Absent'?'selected':''}">Absent</button></div></article>`;
}
async function renderSeating() {
  const roster=await sectionStudents();
  const bySeat=new Map(roster.map(student=>[student.seat.trim().toUpperCase(),student]));
  const studentIds=new Set(roster.map(student=>student.id)),day=$('#attendance-date').value;
  const attendance=(await all('attendance')).filter(record=>record.day===day&&studentIds.has(record.studentId));
  const statusById=new Map(attendance.map(record=>[record.studentId,record.status]));
  $('#seating-date-note').textContent=`Attendance status for ${day}`;
  const leftLabels=['A','B','C','D','E'], rightLabels=['G','H','I','J','K'];
  for (const [container, labels] of [['#left-seats',leftLabels],['#right-seats',rightLabels]]) {
    $(container).innerHTML=[1,2,3,4,5].flatMap(row=>labels.map(letter=>{const seat=`${letter}${row}`,student=bySeat.get(seat);return seatCard(seat,student,student?statusById.get(student.id):'');})).join('');
  }
  const placed=new Set([...leftLabels,...rightLabels].flatMap(letter=>[1,2,3,4,5].map(row=>`${letter}${row}`)));
  const unplaced=roster.filter(student=>!placed.has(student.seat.trim().toUpperCase()));
  $('#unplaced-wrap').hidden=unplaced.length===0;
  $('#unplaced-list').innerHTML=unplaced.map(student=>`<article class="student-card">${portrait(student)}<div class="student-info"><span class="student-name">${esc(student.name)}</span><span class="seat-label">Seat ${esc(student.seat)}</span>${studentDetails(student)}</div></article>`).join('');
}
async function renderHistory() {
  const month=$('#history-month').value; const [roster, records]=await Promise.all([sectionStudents(),all('attendance')]);
  const names=new Map(roster.map(s=>[s.id,s.name])); const filtered=records.filter(a=>a.day.startsWith(month)).sort((a,b)=>a.day.localeCompare(b.day)||String(names.get(a.studentId)||'').localeCompare(names.get(b.studentId)||''));
  if(!filtered.length){$('#history-list').innerHTML='<div class="empty">No attendance records for this month.</div>';return;}
  const grouped=new Map(); for(const row of filtered){if(!names.has(row.studentId))continue;if(!grouped.has(row.day))grouped.set(row.day,[]);grouped.get(row.day).push(row);}
  $('#history-list').innerHTML=[...grouped].map(([day,rows])=>`<section class="history-day"><h3>${day}</h3>${rows.map(r=>`<div class="history-row"><span>${esc(names.get(r.studentId))}</span><span class="status ${r.status}">${r.status}</span></div>`).join('')}</section>`).join('')||'<div class="empty">No attendance records for this month.</div>';
}

document.querySelectorAll('.tab').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.tab,.page').forEach(el=>el.classList.remove('active'));button.classList.add('active');$('#'+button.dataset.page).classList.add('active');if(button.dataset.page==='seating')renderSeating();}));
$('#attendance-date').value=localISO(today); $('#history-month').value=localISO(today).slice(0,7);
resetSheetRows();
$('#sort-surname').addEventListener('click',async()=>{sortBySurname=!sortBySurname;localStorage.setItem(SORT_KEY,sortBySurname?'surname':'seat');await render();});
$('#load-excel').addEventListener('click',async()=>{
  const file=$('#excel-file').files[0];
  if(!file){$('#sheet-result').textContent='Choose an .xlsx or .csv file first.';return;}
  try{
    const extension=file.name.split('.').pop().toLocaleLowerCase();
    if(!['xlsx','csv'].includes(extension))throw new Error('Please choose an .xlsx or .csv file. For older .xls files, open them in Excel and save as .xlsx or .csv.');
    const grid=extension==='csv'?parseCsv(await file.text()):await readXlsxRows(file);
    const imported=studentRowsFromGrid(grid);
    if(!imported.length)throw new Error('No student names were found. Add a Name column, or put names in the first column.');
    const hasDrafts=[...$('#sheet-rows').querySelectorAll('tr')].some(row=>[...row.querySelectorAll('input:not([type=file])')].some(input=>input.value.trim()));
    if(hasDrafts&&!confirm('Replace the unsaved rows in the student spreadsheet with rows from this file?'))return;
    const existing=await sectionStudents(),filled=assignMissingSeats(imported,existing);
    resetSheetRows(0);for(const row of filled)addSheetRow(row);
    sortBySurname=true;localStorage.setItem(SORT_KEY,'surname');$('#sort-surname').textContent='Sort by seat';
    $('#sheet-result').textContent=`Loaded ${filled.length} row${filled.length===1?'':'s'}. Review the rows, add pictures if needed, then choose “Save spreadsheet rows.”`;
    $('#excel-file').value='';
  }catch(error){$('#sheet-result').textContent=error.message||'Could not read that file. Save it as .xlsx or .csv and try again.';}
});
$('#section-select').addEventListener('change',async event=>{activeSectionId=Number(event.target.value);localStorage.setItem(SECTION_KEY,String(activeSectionId));await render();});
$('#section-form').addEventListener('submit',async event=>{event.preventDefault();const name=$('#new-section-name').value.trim();if(!name)return;const sections=await all('sections');if(sections.some(section=>section.name.trim().toLocaleLowerCase()===name.toLocaleLowerCase())){alert('A section with that name already exists.');return;}try{await write('sections',{name},'add');activeSectionId=(await all('sections')).find(section=>section.name===name).id;localStorage.setItem(SECTION_KEY,String(activeSectionId));$('#section-form').reset();$('#save-state').textContent=`${name} added.`;await render();}catch(error){alert('Could not add this section.');}});
$('#attendance-date').addEventListener('change',async()=>{await renderPlan();await renderSeating();}); $('#history-month').addEventListener('change',renderHistory);
$('#student-form').addEventListener('submit',async event=>{event.preventDefault();const name=$('#student-name').value.trim(),seat=$('#student-seat').value.trim(),subject=$('#student-subject').value.trim(),grade=$('#student-grade').value.trim(),file=$('#student-picture').files[0];try{const picture=await imageAsDataUrl(file);await write('students',{name,seat,subject,grade,picture,sectionId:activeSectionId},'add');$('#student-form').reset();$('#save-state').textContent='Student and details saved on this device.';await render();}catch(e){alert(e.name==='ConstraintError'?'That student name or seat is already used in this section.':'Could not save student or picture.');}});
$('#add-sheet-row').addEventListener('click',()=>{addSheetRow();$('#sheet-rows tr:last-child .sheet-name').focus();});
$('#sheet-rows').addEventListener('click',event=>{if(event.target.closest('[data-remove-sheet-row]')){const row=event.target.closest('tr');row.querySelectorAll('.sheet-picture').forEach(input=>{if(input.dataset.previewUrl)URL.revokeObjectURL(input.dataset.previewUrl);});row.remove();if(!$('#sheet-rows tr').length)addSheetRow();}});
$('#clear-sheet').addEventListener('click',()=>{$('#sheet-result').textContent='';resetSheetRows();});
$('#save-sheet').addEventListener('click',async()=>{
  const rows=[...$('#sheet-rows').querySelectorAll('tr')],existing=await sectionStudents();
  const names=new Set(existing.map(s=>s.name.trim().toLocaleLowerCase())),seats=new Set(existing.map(s=>s.seat.trim().toLocaleLowerCase()));
  const drafts=[],issues=[];rows.forEach((row,index)=>{
    row.classList.remove('sheet-invalid');
    const name=row.querySelector('.sheet-name').value.trim(),seat=row.querySelector('.sheet-seat').value.trim(),subject=row.querySelector('.sheet-subject').value.trim(),grade=row.querySelector('.sheet-grade').value.trim();
    if(!name&&!seat&&!subject&&!grade)return;
    const errors=[];if(!name)errors.push('name is required');if(!seat)errors.push('seat is required');
    const normalizedName=name.toLocaleLowerCase(),normalizedSeat=seat.toLocaleLowerCase();
    if(name&&names.has(normalizedName))errors.push('name is already used in this section');if(seat&&seats.has(normalizedSeat))errors.push('seat is already used in this section');
    if(errors.length){row.classList.add('sheet-invalid');issues.push(`Row ${index+1}: ${errors.join(', ')}`);return;}
    names.add(normalizedName);seats.add(normalizedSeat);drafts.push({name,seat,subject,grade,file:row.querySelector('.sheet-picture').files[0]||null,sectionId:activeSectionId});
  });
  if(!drafts.length&&!issues.length){$('#sheet-result').textContent='Enter at least one student row.';return;}
  if(issues.length){$('#sheet-result').innerHTML=`<p>Please fix these rows, then save again:</p><ul>${issues.map(issue=>`<li class="bulk-error">${esc(issue)}</li>`).join('')}</ul>`;return;}
  try{const entries=await Promise.all(drafts.map(async draft=>({name:draft.name,seat:draft.seat,subject:draft.subject,grade:draft.grade,picture:await imageAsDataUrl(draft.file),sectionId:draft.sectionId})));await writeMany('students',entries);resetSheetRows();$('#sheet-result').textContent=`Saved ${entries.length} student${entries.length===1?'':'s'} in this section.`;$('#save-state').textContent=`${entries.length} students saved on this device.`;await render();}
  catch(error){$('#sheet-result').textContent='Could not save the rows. Check for duplicate names or seats and try again.';}
});
$('#bulk-input').addEventListener('input',()=>{pendingBulk=[];$('#add-bulk').disabled=true;$('#bulk-result').textContent='';});
$('#preview-bulk').addEventListener('click',async()=>{
  const raw=$('#bulk-input').value.trim();
  if(!raw){$('#bulk-result').textContent='Paste student rows first.';return;}
  const rows=raw.split(/\r?\n/).map(line=>line.includes('\t')?line.split('\t'):line.split(',')).filter(cells=>cells.some(cell=>cell.trim()));
  if(rows.length&&/^(student\s*)?name$/i.test(rows[0][0].trim())&&/^(seat|seat\s*label)$/i.test((rows[0][1]||'').trim()))rows.shift();
  const existing=await sectionStudents(),names=new Set(existing.map(s=>s.name.trim().toLocaleLowerCase())),seats=new Set(existing.map(s=>s.seat.trim().toLocaleLowerCase()));
  pendingBulk=[];const preview=[];
  rows.forEach((cells,index)=>{
    const name=(cells[0]||'').trim(),seat=(cells[1]||'').trim(),subject=(cells[2]||'').trim(),grade=(cells[3]||'').trim();
    if(!name&&!seat)return;
    const errors=[];if(!name)errors.push('missing name');if(!seat)errors.push('missing seat');
    const normalizedName=name.toLocaleLowerCase(),normalizedSeat=seat.toLocaleLowerCase();
    if(name&&names.has(normalizedName))errors.push('name already used');if(seat&&seats.has(normalizedSeat))errors.push('seat already used');
    if(!errors.length){names.add(normalizedName);seats.add(normalizedSeat);pendingBulk.push({name,seat,subject,grade,picture:'',sectionId:activeSectionId});}
    preview.push(`<li class="${errors.length?'bulk-error':'bulk-ready'}"><span>Row ${index+1}: ${esc(name||'(no name)')} · ${esc(seat||'(no seat)')}</span><strong>${errors.length?esc(errors.join(', ')):'Ready'}</strong></li>`);
  });
  $('#bulk-result').innerHTML=preview.length?`<p>${pendingBulk.length} row(s) ready; ${preview.length-pendingBulk.length} need changes.</p><ul>${preview.join('')}</ul>`:'No student rows found.';
  $('#add-bulk').disabled=pendingBulk.length===0;
  $('#add-bulk').textContent=pendingBulk.length?`Add ${pendingBulk.length} valid student${pendingBulk.length===1?'':'s'}`:'Add valid students';
});
$('#add-bulk').addEventListener('click',async()=>{
  if(!pendingBulk.length)return;
  const count=pendingBulk.length;
  try{await writeMany('students',pendingBulk);pendingBulk=[];$('#bulk-input').value='';$('#bulk-result').textContent=`Added ${count} student${count===1?'':'s'} to this section.`;$('#add-bulk').disabled=true;$('#add-bulk').textContent='Add valid students';$('#save-state').textContent=`${count} students saved on this device.`;await render();}
  catch(error){$('#bulk-result').textContent='Could not add the rows. Check for duplicate names or seats, then preview again.';$('#add-bulk').disabled=true;}
});
$('#plan').addEventListener('click',async event=>{const button=event.target.closest('[data-mark]');if(!button)return;const studentId=Number(button.dataset.id),day=$('#attendance-date').value;await write('attendance',{key:`${studentId}|${day}`,studentId,day,status:button.dataset.mark});$('#save-state').textContent=`Attendance saved for ${day}.`;await renderPlan();await renderSeating();});
$('#seating').addEventListener('click',async event=>{const button=event.target.closest('[data-seat-mark]');if(!button)return;const studentId=Number(button.dataset.id),day=$('#attendance-date').value;await write('attendance',{key:`${studentId}|${day}`,studentId,day,status:button.dataset.seatMark});$('#save-state').textContent=`Attendance saved for ${day}.`;await renderPlan();await renderSeating();});
$('#roster').addEventListener('click',async event=>{const del=event.target.closest('[data-delete]');if(del){if(confirm(`Remove ${del.dataset.name} and their attendance records?`)){await removeStudent(Number(del.dataset.delete));await render();}return;}const edit=event.target.closest('[data-edit]');if(edit){$('#edit-id').value=edit.dataset.edit;$('#edit-seat').value=edit.dataset.seat;$('#edit-dialog').showModal();}});
$('#edit-form').addEventListener('submit',async event=>{if(event.submitter?.id!=='save-seat')return;event.preventDefault();const roster=await all('students'),student=roster.find(s=>s.id===Number($('#edit-id').value));student.seat=$('#edit-seat').value.trim();try{await write('students',student);$('#edit-dialog').close();await render();}catch(e){alert(e.name==='ConstraintError'?'That seat is already assigned.':'Could not update seat.');}});

let installPrompt;
const installButton=$('#install');
const isInstalled=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
window.addEventListener('appinstalled',()=>{installPrompt=null;installButton.textContent='App installed';});
installButton.addEventListener('click',async()=>{
  if(isInstalled()){alert('Classroom Seats is already installed on this device.');return;}
  if(installPrompt){installPrompt.prompt();const choice=await installPrompt.userChoice;installPrompt=null;if(choice.outcome==='accepted')installButton.textContent='App installed';return;}
  const instructions=/Android/i.test(navigator.userAgent)
    ? 'In Chrome, tap ⋮, then “Install app” or “Add to Home screen,” and confirm.'
    : 'In Microsoft Edge or Chrome, open the ⋯ menu and choose “Apps” or “Install this site as an app.” Then confirm.';
  alert(`To install Classroom Seats on this device:\n\n${instructions}`);
});
if('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('./service-worker.js').catch(()=>{$('#save-state').textContent='Offline setup needs this app to be opened from a secure website.';}));
openDb().then(async database=>{db=database;await render();}).catch(()=>{$('#save-state').textContent='This browser could not open local storage. Try a current version of Chrome, Edge, Firefox, or Safari.';});
