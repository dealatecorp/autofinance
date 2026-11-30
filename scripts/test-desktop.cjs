const {_electron}=require('playwright');
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const output=fs.mkdtempSync(path.join(os.tmpdir(),'profitplus-desktop-check-'));
const profile=path.join(output,'profile');const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
let desktop;
const errors=[];
async function launch(){
 const executablePath=process.env.DESKTOP_EXE||require(path.join(root,'node_modules/electron'));
 desktop=await _electron.launch({executablePath,args:[...(process.env.DESKTOP_EXE?[]:[root]),'--hidden','--user-data-dir='+profile],env,timeout:60000});
 const page=await desktop.firstWindow();await page.waitForURL('profitplus://app/index.html');
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE ERROR:',m.text().slice(0,220));});
 await page.waitForSelector('#login-username');
 await desktop.evaluate(({BrowserWindow},directory)=>{
  globalThis.downloads=[];globalThis.printCalls=0;
  const win=BrowserWindow.getAllWindows()[0];
  win.webContents.session.on('will-download',(_event,item)=>{
   const file=directory+'/'+item.getFilename();item.setSavePath(file);
   item.once('done',(_event,state)=>globalThis.downloads.push({file,state}));
  });
  win.webContents.print=(options,callback)=>{globalThis.printCalls++;callback(true);};
 },output);
 return page;
}
async function login(page,username='admin',password='admin123'){await page.fill('#login-username',username);await page.fill('#login-password',password);await page.click('.login-submit');await page.waitForSelector('#app-shell:not([hidden])');}
async function download(page,selector){
 const before=await desktop.evaluate(()=>globalThis.downloads.length);await page.locator(selector).first().click();
 const started=Date.now();while(await desktop.evaluate(()=>globalThis.downloads.length)===before){if(Date.now()-started>30000)throw new Error('Download timed out: '+selector);await new Promise(r=>setTimeout(r,100));}
 const result=await desktop.evaluate(()=>globalThis.downloads.at(-1));assert.equal(result.state,'completed');
 if(result.file.endsWith('.pdf'))assert.equal(fs.readFileSync(result.file).subarray(0,5).toString(),'%PDF-');
 console.log('Verified download:',path.basename(result.file));return result.file;
}
(async()=>{
 console.log('Test output:',output);const page=await launch();await login(page);
 assert.equal(await page.evaluate(()=>typeof window.desktopApp.print),'function');
 assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
 for(const module of ['home','applications','new-application','calculation','customers','receipts','voucher','journal','payment','contra','due','ledger','hp-register','hp-details','od-calculation','monthly','vehicles','vehicle-seizing','branches','lines','books','employees','account-close','daybook','reports','showroom','about'])await page.evaluate(module=>navigate(module),module);
 console.log('All modules opened in Electron.');
 await page.evaluate(()=>{store.customers[0].phone='9876543210';store.customers[0].area='Desktop area';persist();navigate('receipts');});
 const paid=await page.evaluate(()=>store.customers[0].paid);await page.fill('#receiptAmount','100');await page.click('#receipt-form button[type="submit"]');assert.equal(await page.evaluate(()=>store.customers[0].paid),paid+100);
 await page.evaluate(()=>navigate('payment'));await page.fill('#voucher-payee','Desktop test payee');await page.fill('#voucher-account-name','UPI account');await page.selectOption('#voucher-mode','UPI');await page.fill('#voucher-reference','000123456789');await page.fill('#voucher-amount','250');assert(await page.locator('#payment-upi-qr').isVisible());await page.click('#voucher-form button[type="submit"]');assert.equal(await page.evaluate(()=>store.vouchers[0].payee),'Desktop test payee');
 await download(page,'[data-action="export-vouchers"]');
 await page.evaluate(()=>navigate('new-application'));await page.click('[data-action="find-application"]');await page.fill('#customer-search-query','Ananya');await page.click('.customer-search-dialog button[value="find"]');await page.waitForFunction(()=>document.querySelector('#application-form').dataset.editingCode==='HP-1042');console.log('Desktop customer search dialog passed.');
 await page.evaluate(()=>navigate('employees'));await page.fill('#employeeCode','EMP-DESKTOP');await page.fill('#employeeName','Desktop Employee');await page.fill('#employeeUsername','desktop-employee');await page.fill('#employeePassword','desktop-test-123');await page.selectOption('#employeeBranch',{label:'Kothavalasa'});await page.click('#employee-form button[type="submit"]');assert.equal(await page.evaluate(()=>store.employees[0].username),'desktop-employee');
 await page.evaluate(()=>navigate('applications'));await download(page,'[data-action="export-application"]');await download(page,'[data-action="export-applications"]');
 await page.evaluate(()=>navigate('due'));await download(page,'[data-action="export-due"][data-format="pdf_1"]');await download(page,'[data-action="export-due"][data-format="pdf_2"]');await page.click('.due-actions [data-action="print-due"]');await page.waitForFunction(()=>!document.body.classList.contains('printing-due-report'));assert.equal(await desktop.evaluate(()=>globalThis.printCalls),1);
 await page.screenshot({path:path.join(output,'desktop-app.png'),fullPage:true});
 await page.click('#profile-button');const backupFile=await download(page,'[data-action="export-backup"]');const backup=JSON.parse(fs.readFileSync(backupFile,'utf8'));assert.equal(backup.store.customers[0].phone,'9876543210');assert.equal(backup.store.employees.length,1);assert.equal(backup.store.vouchers.length,1);
 await page.evaluate(()=>{store.customers[0].name='Changed after backup';persist();window.confirm=()=>true;});await page.setInputFiles('#backup-file',backupFile);await page.waitForSelector('#login-root:not([hidden])');await login(page);assert.equal(await page.evaluate(()=>store.customers[0].name),'Ananya Rao');assert(fs.readdirSync(path.join(profile,'backups')).some(name=>name.endsWith('.json')));
 console.log('Backup restore and recovery copy passed.');
 await page.evaluate(()=>logOut());await login(page,'desktop-employee','desktop-test-123');assert.equal(await page.evaluate(()=>currentRole),'employee');assert.equal(await page.locator('[data-action="export-backup"]').isVisible(),false);await page.evaluate(()=>navigate('due'));assert.equal(await page.evaluate(()=>currentPage),'due');
 await desktop.close();const restarted=await launch();await login(restarted);assert.equal(await restarted.evaluate(()=>store.customers[0].paid),paid+100);assert.equal(await restarted.evaluate(()=>store.vouchers.length),1);assert.equal(await restarted.evaluate(()=>store.employees.length),1);console.log('Records survived application restart.');
 assert.deepEqual(errors,[]);await desktop.close();console.log('Desktop smoke test passed:',output);
})().catch(async error=>{console.error(error);if(desktop)await desktop.close().catch(()=>{});process.exit(1)});
