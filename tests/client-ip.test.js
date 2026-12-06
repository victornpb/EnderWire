import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveClientIp } from '../src/server/api/client-ip.js';

function request(remoteAddress, headers = {}) {
	return { socket: { remoteAddress }, headers };
}

test('client IP resolution uses a forwarded proxy address when available', () => {
	assert.equal(resolveClientIp(request('127.0.0.1', { 'cf-connecting-ip': '203.0.113.10' })), '203.0.113.10');
	assert.equal(resolveClientIp(request('127.0.0.1', { 'x-forwarded-for': '198.51.100.7, 127.0.0.1' })), '198.51.100.7');
	assert.equal(resolveClientIp(request('203.0.113.20', { 'true-client-ip': '198.51.100.7' })), '198.51.100.7');
	assert.equal(resolveClientIp(request('203.0.113.20', { 'x-real-ip': '198.51.100.7' })), '198.51.100.7');
	assert.equal(resolveClientIp(request('127.0.0.1', { 'cf-connecting-ip': 'not-an-ip' })), '127.0.0.1');
});
