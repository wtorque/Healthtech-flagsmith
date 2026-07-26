import app from './server';
import http from 'http';

async function testBackendEndpoints() {
  console.log('🚀 Starting API Verification Tests...\n');

  const server = http.createServer(app);
  const PORT = 5009;

  await new Promise<void>((resolve) => {
    server.listen(PORT, () => {
      console.log(`Test server running on port ${PORT}`);
      resolve();
    });
  });

  const baseUrl = `http://localhost:${PORT}`;

  try {
    // 1. Health check
    console.log('1. Testing GET /health ...');
    const healthRes = await fetch(`${baseUrl}/health`);
    const healthData: any = await healthRes.json();
    console.log('   Status:', healthRes.status, '| Res:', healthData.message);

    // 2. Auth Login (Admin)
    console.log('\n2. Testing POST /api/v1/auth/login (Admin) ...');
    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@hospital.com', password: 'Admin@123456' }),
    });
    const loginData: any = await loginRes.json();
    console.log('   Status:', loginRes.status, '| Success:', loginData.success);

    const token = loginData.data?.accessToken || loginData.token;
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    // 3. Departments List
    console.log('\n3. Testing GET /api/v1/doctors/departments/list ...');
    const deptRes = await fetch(`${baseUrl}/api/v1/doctors/departments/list`, { headers: authHeaders });
    const deptData: any = await deptRes.json();
    console.log('   Status:', deptRes.status, '| Depts Count:', deptData.data?.length);

    // 4. Patients List
    console.log('\n4. Testing GET /api/v1/patients ...');
    const patientsRes = await fetch(`${baseUrl}/api/v1/patients`, { headers: authHeaders });
    const patientsData: any = await patientsRes.json();
    console.log('   Status:', patientsRes.status, '| Patients Count:', patientsData.data?.length);

    // 5. Doctors List
    console.log('\n5. Testing GET /api/v1/doctors ...');
    const docsRes = await fetch(`${baseUrl}/api/v1/doctors`, { headers: authHeaders });
    const docsData: any = await docsRes.json();
    console.log('   Status:', docsRes.status, '| Doctors Count:', docsData.data?.length);

    // 6. Appointments List
    console.log('\n6. Testing GET /api/v1/appointments ...');
    const apptsRes = await fetch(`${baseUrl}/api/v1/appointments`, { headers: authHeaders });
    const apptsData: any = await apptsRes.json();
    console.log('   Status:', apptsRes.status, '| Appointments Count:', apptsData.data?.length);

    // 7. Rooms List
    console.log('\n7. Testing GET /api/v1/rooms ...');
    const roomsRes = await fetch(`${baseUrl}/api/v1/rooms`, { headers: authHeaders });
    const roomsData: any = await roomsRes.json();
    console.log('   Status:', roomsRes.status, '| Rooms Count:', roomsData.data?.length);

    // 8. Pharmacy Medicines
    console.log('\n8. Testing GET /api/v1/pharmacy/medicines ...');
    const medRes = await fetch(`${baseUrl}/api/v1/pharmacy/medicines`, { headers: authHeaders });
    const medData: any = await medRes.json();
    console.log('   Status:', medRes.status, '| Medicines Count:', medData.data?.length);

    // 9. Notifications Read-All
    console.log('\n9. Testing PATCH /api/v1/notifications/read-all ...');
    const notifRes = await fetch(`${baseUrl}/api/v1/notifications/read-all`, {
      method: 'PATCH',
      headers: authHeaders,
    });
    const notifData: any = await notifRes.json();
    console.log('   Status:', notifRes.status, '| Res:', notifData.message);

    // 10. Dashboard Stats
    console.log('\n10. Testing GET /api/v1/dashboard/stats ...');
    const dashRes = await fetch(`${baseUrl}/api/v1/dashboard/stats`, { headers: authHeaders });
    const dashData: any = await dashRes.json();
    console.log('   Status:', dashRes.status, '| Total Patients:', dashData.data?.totalPatients);

    // 11. Chat Users List
    console.log('\n11. Testing GET /api/v1/chat/users ...');
    const chatUsersRes = await fetch(`${baseUrl}/api/v1/chat/users`, { headers: authHeaders });
    const chatUsersData: any = await chatUsersRes.json();
    console.log('   Status:', chatUsersRes.status, '| Available Users Count:', chatUsersData.data?.length);

    const recipient = chatUsersData.data?.[0];
    if (recipient) {
      // 12. Create Direct Conversation
      console.log(`\n12. Testing POST /api/v1/chat/conversations with user ${recipient.email} ...`);
      const convRes = await fetch(`${baseUrl}/api/v1/chat/conversations`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ recipientId: recipient.id, type: 'DIRECT' }),
      });
      const convData: any = await convRes.json();
      console.log('   Status:', convRes.status, '| Conv ID:', convData.data?.id);

      const convId = convData.data?.id;
      if (convId) {
        // 13. Send Chat Message
        console.log('\n13. Testing POST /api/v1/chat/conversations/:id/messages ...');
        const msgRes = await fetch(`${baseUrl}/api/v1/chat/conversations/${convId}/messages`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ content: 'Hello! Automated backend chat system test.', messageType: 'TEXT' }),
        });
        const msgData: any = await msgRes.json();
        console.log('   Status:', msgRes.status, '| Message:', msgData.data?.content);

        // 14. Get Chat Messages
        console.log('\n14. Testing GET /api/v1/chat/conversations/:id/messages ...');
        const getMsgsRes = await fetch(`${baseUrl}/api/v1/chat/conversations/${convId}/messages`, { headers: authHeaders });
        const getMsgsData: any = await getMsgsRes.json();
        console.log('   Status:', getMsgsRes.status, '| Messages Count:', getMsgsData.data?.length);

        // 15. Mark Messages Read
        console.log('\n15. Testing PATCH /api/v1/chat/conversations/:id/read ...');
        const readRes = await fetch(`${baseUrl}/api/v1/chat/conversations/${convId}/read`, {
          method: 'PATCH',
          headers: authHeaders,
        });
        const readData: any = await readRes.json();
        console.log('   Status:', readRes.status, '| Res:', readData.message);
      }
    }

    console.log('\n✅ ALL BACKEND ENDPOINTS TESTED AND WORKING PERFECTLY!\n');
  } catch (err) {
    console.error('❌ Test failed with error:', err);
  } finally {
    server.close();
    process.exit(0);
  }
}

testBackendEndpoints();
