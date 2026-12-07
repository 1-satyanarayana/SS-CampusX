import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

/**
 * k6 Performance & Stress Test for 10,000 Concurrent Students + 12,000 Stress Peak
 *
 * Usage:
 *   k6 run -e BASE_URL=https://lms.yourdomain.com -e TEST_EMAIL=student@demo.edu -e TEST_PASSWORD=ChangeMe@123 -e ASSESSMENT_ID=<uuid> tests/load/k6-10k-exam-load.js
 */
const errorRate = new Rate('errors');
const autosaveDuration = new Trend('autosave_duration');

export const options = {
  stages: [
    { duration: '2m', target: 1000 },   // Stage 1: 1,000 concurrent users
    { duration: '3m', target: 3000 },   // Stage 2: 3,000 concurrent users
    { duration: '3m', target: 5000 },   // Stage 3: 5,000 concurrent users
    { duration: '5m', target: 10000 },  // Stage 4: 10,000 concurrent users target
    { duration: '3m', target: 12000 },  // Stage 5: 12,000-user stress test
    { duration: '2m', target: 0 },      // Graceful ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],   // Target API p95 < 500ms
    errors: ['rate<0.01'],              // < 1% error rate
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000';

export default function () {
  // 1. Health check probe
  const healthRes = http.get(`${BASE_URL}/health`);
  check(healthRes, { 'health 200': (r) => r.status === 200 });

  // 2. If credentials + assessment ID provided, run full login -> start -> autosave -> submit flow
  if (__ENV.TEST_EMAIL && __ENV.TEST_PASSWORD) {
    const loginRes = http.post(
      `${BASE_URL}/api/auth/login`,
      JSON.stringify({ identifier: __ENV.TEST_EMAIL, password: __ENV.TEST_PASSWORD }),
      { headers: { 'Content-Type': 'application/json' } }
    );

    const okLogin = check(loginRes, { 'login 200': (r) => r.status === 200 });
    if (!okLogin) {
      errorRate.add(1);
      return;
    }

    const token = loginRes.json('accessToken');
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    if (__ENV.ASSESSMENT_ID) {
      const startRes = http.post(
        `${BASE_URL}/api/exam-engine/student/exams/${__ENV.ASSESSMENT_ID}/start`,
        null,
        { headers: authHeaders }
      );
      if (startRes.status === 200) {
        const attemptId = startRes.json('attempt.id');
        const firstQuestionId = startRes.json('questions.0.id');

        if (attemptId && firstQuestionId) {
          const t0 = Date.now();
          const saveRes = http.post(
            `${BASE_URL}/api/exam-engine/attempts/${attemptId}/autosave`,
            JSON.stringify({
              assessmentQuestionId: firstQuestionId,
              answerPayload: { selectedKey: 'A' },
              clientSequence: Date.now(),
            }),
            { headers: authHeaders }
          );
          autosaveDuration.add(Date.now() - t0);
          check(saveRes, { 'autosave 200': (r) => r.status === 200 }) || errorRate.add(1);
        }
      }
    }
  }

  sleep(1);
}
