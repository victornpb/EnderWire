import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

test('actual Java guards reject stale items, missing paths, wrong types and malformed assertions', () => {
	let javaHome = process.env.JAVA_HOME;
	if (!javaHome && process.platform === 'win32') {
		const candidate = join(process.env.APPDATA, 'Polyfrost/OneClient/metadata/java/microsoft-jdk-25.0.5.1-windows-x64/jdk-25.0.5.1+2');
		if (existsSync(candidate)) javaHome = candidate;
	}
	const executable = name => javaHome ? join(javaHome, 'bin', name + (process.platform === 'win32' ? '.exe' : '')) : name;
	const cache = join(process.env.GRADLE_USER_HOME || join(homedir(), '.gradle'), 'caches/modules-2/files-2.1/com.google.code.gson/gson');
	const jars = readdirSync(cache, { recursive: true }).filter(path => path.endsWith('.jar')).sort();
	const gson = join(cache, jars.at(-1));
	const directory = mkdtempSync(join(tmpdir(), 'bridge-guards-'));
	try {
		const harness = join(directory, 'GuardCheck.java');
		writeFileSync(harness, `package com.victornpb.mcremote;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
public class GuardCheck {
	public static void main(String[] args) {
		var state = JsonParser.parseString("{\\\"inventory\\\":[{\\\"fingerprint\\\":\\\"tool\\\",\\\"count\\\":1}],\\\"enabled\\\":true,\\\"empty\\\":null}").getAsJsonObject();
		ActionGuards.check(state, JsonParser.parseString("[{\\\"path\\\":[\\\"enabled\\\"],\\\"value\\\":true},{\\\"path\\\":[\\\"inventory\\\",0,\\\"fingerprint\\\"],\\\"value\\\":\\\"tool\\\"}]"));
		String[] rejected = {
			"[{\\\"path\\\":[\\\"inventory\\\",0,\\\"fingerprint\\\"],\\\"value\\\":\\\"deepslate\\\"}]",
			"[{\\\"path\\\":[\\\"inventory\\\",0,\\\"count\\\"],\\\"value\\\":\\\"1\\\"}]",
			"[{\\\"path\\\":[\\\"missing\\\"],\\\"value\\\":null}]",
			"[{\\\"path\\\":[\\\"inventory\\\",0.5],\\\"value\\\":null}]",
			"[{\\\"path\\\":[\\\"inventory\\\",-1],\\\"value\\\":null}]",
			"[{\\\"path\\\":[\\\"inventory\\\",999999999999999999999],\\\"value\\\":null}]",
			"[{\\\"path\\\":[],\\\"value\\\":null}]",
			"[{\\\"path\\\":[true],\\\"value\\\":null}]",
			"[{\\\"path\\\":[\\\"enabled\\\"],\\\"value\\\":true,\\\"extra\\\":1}]",
			"[{\\\"path\\\":[\\\"enabled\\\"],\\\"value\\\":true},{\\\"path\\\":[\\\"inventory\\\",0,\\\"count\\\"],\\\"value\\\":64}]",
			"[]", "null", "{}"
		};
		for (String input : rejected) {
			try { ActionGuards.check(state, JsonParser.parseString(input)); }
			catch (IllegalArgumentException error) { continue; }
			throw new AssertionError("Accepted invalid guard: " + input);
		}
		System.out.print("passed");
	}
}`);
		execFileSync(executable('javac'), ['-cp', gson, '-d', directory, harness, resolve('mod/src/main/java/com/victornpb/mcremote/ActionGuards.java')], { encoding: 'utf8' });
		assert.equal(execFileSync(executable('java'), ['-cp', directory + delimiter + gson, 'com.victornpb.mcremote.GuardCheck'], { encoding: 'utf8' }), 'passed');
	} finally { rmSync(directory, { recursive: true, force: true }); }
});
