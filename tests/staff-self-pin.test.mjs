import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../app/pilot/'+name+'.tsx',import.meta.url),'utf8');
test('new people receive an invitation without a manager-supplied PIN',()=>{
 const form=read('person-function-settings');
 assert.doesNotMatch(form,/savePersonPin|setPin\(|type="password"|set_person_pin/);
 assert.match(form,/if\(!createdId.current\)[\s\S]*action:'create'[\s\S]*createdId.current=r.data.staffId;setReceipt\(r.data.login\)/);
 assert.match(form,/save_person_data_access[\s\S]*if\(access.error\)throw access.error;\s*setReady\(true\)/);
 assert.match(form,/StaffInvitationCard token=\{receipt.activationCode\}/);
 assert.match(read('person-pin-settings'),/if\(person.pin_status==='UNSET'\)return[\s\S]*StaffInvitationCard/);
 assert.match(read('pilot-client'),/confirm_pin[\s\S]*action: "activate", invitationToken: activationCode/);
});
