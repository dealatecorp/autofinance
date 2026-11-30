const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function app() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8')
    .replace('restoreAuthenticatedSession();updateClock();setInterval(updateClock,30000);', '');
  const context = vm.createContext({
    structuredClone, console, setTimeout, clearTimeout,
    localStorage: { getItem: () => null }, sessionStorage: { getItem: () => null },
    document: { addEventListener() {}, querySelector: () => null },
    window: { addEventListener() {} },
    ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} }
  });
  vm.runInContext(source, context);
  return code => vm.runInContext(code, context);
}

test('installment counts cover partial payments, settlement rounding, and missing EMI', () => {
  const run = app();
  for (const [customer, expected] of [
    [{ months: 24, emi: 100, paid: 0 }, [24,0,24]],
    [{ months: 24, emi: 100, paid: 250 }, [24,2,22]],
    [{ months: 3, emi: 334, paid: 1000, totalPayable: 1000 }, [3,3,0]],
    [{ months: 12, emi: 100, paid: 2000 }, [12,12,0]],
    [{ months: 12, emi: 0, paid: 100 }, [12,0,12]]
  ]) {
    const counts = run(`installmentCounts(${JSON.stringify(customer)})`);
    assert.deepEqual([counts.total,counts.paid,counts.remaining], expected);
  }
});

test('due report preserves filters, phone, area, and installment counts without mutating accounts', () => {
  const run = app();
  run(`store.customers=[
    {code:'HP-1',name:'Test Customer',phone:'9876543210',area:'Main Road',village:'Town',status:'Active',months:12,emi:100,totalPayable:1200,paid:250,nextDue:'2026-11-01'},
    {code:'HP-2',name:'Other Customer',village:'Other',status:'Active',months:12,emi:100,totalPayable:1200,paid:0,nextDue:'2026-11-01'}
  ];store.transactions=[];`);
  const before=run('JSON.stringify(store)');
  const matrix=run(`dueReportMatrix({village:'Town',onDate:'2026-11-27'})`);
  assert.equal(matrix.length,2);
  const row=Object.fromEntries(matrix[0].map((label,index)=>[label,matrix[1][index]]));
  assert.equal(row['Phone No.'],'9876543210');
  assert.equal(row.Area,'Main Road');
  assert.equal(row['Total Installments'],12);
  assert.equal(row['Paid Installments'],2);
  assert.equal(row['Installments to Be Paid'],10);
  assert.equal(run('JSON.stringify(store)'),before);
  assert.equal(run(`dueReportMatrix({village:'No matches'}).length`),1);
  assert.equal(run(`customerArea({village:'Fallback town'})`),'Fallback town');
  const fields=run('customerDetailGroups(store.customers[0]).flatMap(group=>group[1])');
  assert.equal(fields.find(([label])=>label==='Phone number')[1],'9876543210');
  assert.equal(fields.find(([label])=>label==='Area')[1],'Main Road');
});

test('pdf_2 groups overdue installments and calculates summary totals', () => {
  const run=app();
  run(`store.customers=[{code:'HP-1',name:'Test',phone:'9876543210',area:'Town',status:'Active',months:12,emi:100,totalPayable:1200,paid:250,dpDue:50,nextDue:'2026-11-01'}];store.transactions=[];
    downloadPdf=(filename,definition)=>{globalThis.result={filename,definition}};
    const options={onDate:'2026-11-27',branch:'All branches',village:'All villages'};
    exportDueSummary(options,dueReportMatrix(options));`);
  assert.equal(run('result.filename'),'profit-plus-due-list-pdf_2.pdf');
  const tables=run('result.definition.content.filter(node=>node.table).map(node=>node.table.body)');
  assert.equal(tables[0][1][0],'1');
  assert.equal(tables[0][1][1],'1');
  assert.match(tables[0][1][2],/100/);
  assert.match(tables[0][1][4],/150/);
  assert.equal(tables[1][1][1].text,'9876543210');
  assert.deepEqual(Array.from(tables[1][1].slice(3,6)),['12','2','10']);
});

test('voucher exports create PDFs for each entry kind and keep saved fields', () => {
  const run=app();
  run(`downloadPdf=(filename,definition)=>{globalThis.result={filename,definition}};
    store.vouchers=['voucher','payment','journal','contra'].map(kind=>({
      id:kind,kind,date:'2026-11-27',number:kind+'-123',accountName:'Cash account',amount:1500,
      bank:'Test bank',reference:'000123456789',description:'Saved '+kind+' entry'
    }));`);
  for (const kind of ['voucher','payment','journal','contra']) {
    run(`document.querySelector=()=>({dataset:{kind:'${kind}'}});exportVouchers();`);
    assert.equal(run('result.filename'),`profit-plus-${kind}-entries.pdf`);
    const table=run('result.definition.content.find(node=>node.table).table');
    assert.equal(table.body.length,2);
    const text=JSON.stringify(table.body);
    assert.match(text,new RegExp(`Saved ${kind} entry`));
    assert.match(text,/000123456789/);
    assert.match(text,/1,500/);
  }
});

test('monthly PDF exports respect date, branch and transaction type filters', () => {
  const run=app();
  run(`downloadPdf=(filename,definition)=>{globalThis.result={filename,definition}};
    store.customers=[{code:'HP-1',name:'Selected Customer',branch:'Office'},{code:'HP-2',name:'Other Customer',branch:'Other'}];
    store.transactions=[
      {id:'RC-1',code:'HP-1',date:'2026-11-25',type:'Collection',amount:1234,reference:'000123'},
      {id:'RC-2',code:'HP-1',date:'2026-10-25',type:'Collection',amount:999},
      {id:'RC-3',code:'HP-2',date:'2026-11-25',type:'Collection',amount:999}
    ];
    const filters={'#monthly-from':'2026-11-01','#monthly-to':'2026-11-27','#monthly-branch':'Office','#monthly-type':'Collection'};
    document.querySelector=selector=>({value:filters[selector]});exportMonthly();`);
  assert.equal(run('result.filename'),'profit-plus-monthly-transactions.pdf');
  const table=run('result.definition.content.find(node=>node.table).table');
  assert.equal(table.body.length,2);
  assert.match(JSON.stringify(table.body),/Selected Customer/);
  assert.doesNotMatch(JSON.stringify(table.body),/Other Customer|RC-2|RC-3/);
  assert.match(JSON.stringify(table.body),/1,234/);
});

test('account register PDF includes every account and handles an empty list', () => {
  const run=app();
  run(`downloadPdf=(filename,definition)=>{globalThis.result={filename,definition}};exportApplications();`);
  assert.equal(run('result.filename'),'profit-plus-account-register.pdf');
  assert.equal(run("result.definition.content.filter(node=>node.pageBreak==='before').length"),3);
  assert.match(run('JSON.stringify(result.definition.content)'),/HP-1042/);
  assert.match(run('JSON.stringify(result.definition.content)'),/HP-1014/);
  run('exportApplications([]);');
  assert.match(run('JSON.stringify(result.definition.content)'),/No customer accounts to export/);
  run("exportTablePdf('empty.pdf','Empty report',[['Date','Amount']]);");
  assert.match(run('JSON.stringify(result.definition.content)'),/No records to export/);
});

test('both due PDF buttons retain the complete saved phone number', () => {
  const run=app();
  run(`downloadPdf=(filename,definition)=>{globalThis.result={filename,definition}};
    store.customers=[{code:'HP-1',name:'Test',phone:'+91 09876543210',area:'Town',status:'Active',months:12,emi:100,totalPayable:1200,paid:0,nextDue:isoDate()}];
    store.transactions=[];exportDue('pdf_1');`);
  const table1=run('result.definition.content.find(node=>node.table).table');
  const phoneIndex=table1.body[0].findIndex(cell=>cell.text==='Phone No.');
  assert.equal(table1.body[1][phoneIndex].text,'+91 09876543210');
  assert.equal(table1.body[1][phoneIndex].noWrap,true);
  run("exportDue('pdf_2');");
  assert.equal(run('result.filename'),'profit-plus-due-list-pdf_2.pdf');
  const phone2=run('result.definition.content.filter(node=>node.table)[1].table.body[1][1]');
  assert.equal(phone2.text,'+91 09876543210');
  assert.equal(phone2.noWrap,true);
});

test('due page includes every reference action and retains both PDF buttons', () => {
  const run=app();
  const html=run('duePage()');
  for(const label of ['Generate due list','Seizing','Monthly Collection','Addresslist','Advance Payment','Due list Villagewise','Generate HP Demand and Collection','Print HP Demand and Collection','Print Demand details','Print Due list','DP Due List','Not paid','Print Abstract','Time over','Due list Mandalam','Close','Export pdf_1','Export pdf_2']) {
    assert.ok(html.includes(label),`Missing control: ${label}`);
  }
  assert.match(html,/aria-pressed="false"/);
});

test('villagewise and installment sorting work and abstract keeps grouped totals', () => {
  const run=app();
  run(`store.customers=[
    {code:'HP-1',name:'Customer C',village:'Village C',status:'Active',emi:100,totalPayable:1200,paid:0,nextDue:'2026-11-20'},
    {code:'HP-2',name:'Customer A',village:'Village A',status:'Active',emi:100,totalPayable:1200,paid:100,nextDue:'2026-10-01'},
    {code:'HP-3',name:'Customer B',village:'Village C',status:'Active',emi:100,totalPayable:1200,paid:100,nextDue:'2026-11-01'}
  ];`);
  assert.deepEqual(Array.from(run("dueAccounts({mode:'villagewise'}).map(customer=>customer.code)")),['HP-2','HP-3','HP-1']);
  assert.deepEqual(Array.from(run("dueAccounts({sort:'Installments',onDate:'2026-11-27'}).map(customer=>customer.code)")),['HP-2','HP-1','HP-3']);
  const matrix=run('dueAbstractMatrix()');
  assert.equal(matrix.length,3);
  assert.deepEqual(Array.from(matrix.find(row=>row[0]==='Village C')),['Village C',2,200]);
});

test('data backups preserve all records and reject damaged finance data', () => {
  const run=app();
  assert.equal(run('JSON.stringify(parseBackup(JSON.stringify(createBackup())).store)'),run('JSON.stringify(store)'));
  run(`const backup=createBackup();backup.store=structuredClone(store);backup.store.customers[0].customerPhoto='data:image/jpeg;base64,TEST';backup.store.employees=[{id:'EMP-1',username:'collector',password:'test-password'}];backup.store.nextCode=2000;globalThis.validBackup=JSON.stringify(backup);`);
  assert.equal(run('parseBackup(validBackup).store.nextCode'),2000);
  assert.equal(run('parseBackup(validBackup).store.customers[0].customerPhoto'),'data:image/jpeg;base64,TEST');
  assert.equal(run('parseBackup(validBackup).store.employees[0].username'),'collector');
  assert.throws(()=>run("parseBackup('{bad json')"));
  assert.throws(()=>run("parseBackup(JSON.stringify({customers:[]}))"));
  assert.throws(()=>run("{const b=JSON.parse(validBackup);b.store.customers[0].paid=-100;parseBackup(JSON.stringify(b));}"),/finance amounts/);
  assert.throws(()=>run("{const b=JSON.parse(validBackup);b.store.customers.push(b.store.customers[0]);parseBackup(JSON.stringify(b));}"),/duplicate/);
  assert.throws(()=>run("{const b=JSON.parse(validBackup);b.store.employees={};parseBackup(JSON.stringify(b));}"),/employees/);
  assert.throws(()=>run("{const b=JSON.parse(validBackup);b.store.nextCode=0;parseBackup(JSON.stringify(b));}"),/counters/);
});
