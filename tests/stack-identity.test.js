import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { findJavaHome } from '../.scripts/java-home.js';

test('Java identity cache delegates to native component equality and ignores display strings and count', () => {
	const javaHome = findJavaHome();
	const executable = name => javaHome ? join(javaHome, 'bin', name + (process.platform === 'win32' ? '.exe' : '')) : name;
	const directory = mkdtempSync(join(tmpdir(), 'stack-identity-'));
	try {
		const stack = join(directory, 'ItemStack.java');
		const check = join(directory, 'IdentityCheck.java');
		writeFileSync(stack, `package net.minecraft.world.item;
public class ItemStack {
	final String components; final int count;
	public ItemStack(String components, int count) { this.components = components; this.count = count; }
	public boolean isEmpty() { return count == 0; }
	public ItemStack copyWithCount(int count) { return new ItemStack(components, count); }
	public static boolean isSameItemSameComponents(ItemStack a, ItemStack b) { return a.components.equals(b.components); }
	public String toString() { return components + " price for " + count; }
}`);
		writeFileSync(check, `package com.victornpb.mcremote;
import net.minecraft.world.item.ItemStack;
public class IdentityCheck {
	public static void main(String[] args) {
		var identity = new StackIdentity();
		var full = new ItemStack("deepslate", 64);
		var partial = new ItemStack("deepslate", 63);
		if (full.toString().equals(partial.toString())) throw new AssertionError();
		if (!identity.key(full).equals(identity.key(partial))) throw new AssertionError("Count changed native identity");
		if (identity.key(full).equals(identity.key(new ItemStack("renamed", 64)))) throw new AssertionError("Different components matched");
		if (!identity.key(new ItemStack("air", 0)).isEmpty()) throw new AssertionError();
		System.out.print("passed");
	}
}`);
		execFileSync(executable('javac'), ['-d', directory, stack, check, resolve('src/mod/src/main/java/com/victornpb/mcremote/StackIdentity.java')], { encoding: 'utf8' });
		assert.equal(execFileSync(executable('java'), ['-cp', directory, 'com.victornpb.mcremote.IdentityCheck'], { encoding: 'utf8' }), 'passed');
	} finally { rmSync(directory, { recursive: true, force: true }); }
});
