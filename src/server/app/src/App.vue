<template>
	<main v-if="!ui.remote" class="login-screen">
		<div class="login-shell">
			<form class="login-card" @submit.prevent="connect()">
				<div class="login-brand">
					<div class="login-emblem" aria-hidden="true">
						<span class="login-emblem-core"></span>
					</div>
					<div class="login-heading">
						<h1>{{ appName }}</h1>
						<p class="login-tagline">{{ appTagline }}</p>
					</div>
				</div>
				<div class="login-role" role="group" aria-label="Access level">
					<button type="button" class="login-role-btn" :class="{ active: !ui.guest }" :aria-pressed="!ui.guest" @click="setLoginRole(false)">
						<UiIcon name="controls" />
						<span>Owner</span>
					</button>
					<button type="button" class="login-role-btn" :class="{ active: ui.guest }" :aria-pressed="ui.guest" @click="setLoginRole(true)">
						<UiIcon name="users" />
						<span>Guest</span>
					</button>
				</div>
				<p v-if="ui.guest" class="login-guest-note">Read-only view of inventory, chat, and market. Game controls are disabled.</p>
				<div v-if="ui.p2pMode && ui.p2pRoomInput && !ui.p2pEditingRoom" class="login-room-pill">
					<div class="login-room-info">
						<UiIcon name="globe" class="login-room-icon" />
						<span class="login-room-label">Room</span>
						<code class="login-room-code">{{ ui.p2pRoomInput }}</code>
					</div>
					<button type="button" class="login-room-edit" @click="ui.p2pEditingRoom = true">Change</button>
				</div>
				<div v-else-if="ui.p2pMode" class="login-field">
					<div class="login-label-row">
						<label for="p2p-room">Room code</label>
						<span class="login-help-tip" tabindex="0" role="button" aria-label="Where to find your room code" aria-describedby="p2p-room-tip">
							<span class="login-help-mark" aria-hidden="true">?</span>
							<span id="p2p-room-tip" class="login-help-bubble" role="tooltip">
								<strong class="login-help-title">Find your room code</strong>
								<span class="login-help-item">Run in Minecraft chat:</span>
								<code class="login-help-cmd">/enderwire p2p enable</code>
								<span class="login-help-item">Or open <strong>Settings &rarr; Remote P2P</strong></span>
							</span>
						</span>
					</div>
					<div class="login-input-wrap">
						<UiIcon name="globe" class="login-input-icon" />
						<input id="p2p-room" v-model="ui.p2pRoomInput" type="text" placeholder="ew-xxxx-xxxx-xxxx" autocomplete="off" spellcheck="false" required>
					</div>
				</div>
				<div v-if="!ui.guest || ui.p2pMode || ui.guestAccess.passwordRequired" class="login-field">
					<div class="login-label-row">
						<label for="password">Password</label>
						<span v-if="ui.guest && !ui.p2pMode" class="login-optional">Required</span>
						<span v-else-if="ui.guest && ui.p2pMode" class="login-optional">Optional</span>
					</div>
					<div class="login-input-wrap">
						<UiIcon name="lock" class="login-input-icon" />
						<input id="password" v-model="ui.password" :type="ui.showPassword ? 'text' : 'password'" :placeholder="ui.guest ? 'Guest password' : 'Gateway password'" autocomplete="current-password" :required="!ui.guest">
						<button type="button" class="login-reveal-btn" :aria-label="ui.showPassword ? 'Hide password' : 'Show password'" :title="ui.showPassword ? 'Hide password' : 'Show password'" :aria-pressed="ui.showPassword" @click="ui.showPassword = !ui.showPassword">
							<UiIcon :name="ui.showPassword ? 'eye-off' : 'eye'" />
						</button>
					</div>
				</div>
				<p v-if="ui.loginError" class="login-error" role="alert">{{ ui.loginError }}</p>
				<button class="login-submit" type="submit" :disabled="ui.connecting">
					<span v-if="ui.connecting" class="login-spinner" aria-hidden="true"></span>
					<span v-if="ui.connecting">{{ ui.p2pMode ? 'Connecting P2P...' : 'Connecting...' }}</span>
					<template v-else>
						<span>{{ ui.p2pMode ? 'Connect via P2P' : 'Connect to your client' }}</span>
						<UiIcon name="arrow" />
					</template>
				</button>
				<details v-if="loginDetails.steps.length" class="login-details" :open="loginDetails.open" @toggle="loginDetails.open = $event.target.open">
					<summary>Connection details</summary>
					<ol class="login-steps" aria-label="Connection progress">
						<li v-for="(step, index) in loginDetails.steps" :key="index">
							<time>{{ step.elapsed }}s</time>
							<span>{{ step.message }}</span>
						</li>
					</ol>
				</details>
				<div class="login-session-meta" :class="{ 'has-toggle': !ui.staticHost }">
					<span class="login-session-badge">
						<span class="login-session-dot" :class="{ 'is-p2p': ui.p2pMode }" aria-hidden="true"></span>
						<span class="login-session-label">{{ ui.p2pMode ? 'Remote P2P' : 'Local gateway' }}</span>
					</span>
					<button v-if="!ui.staticHost" type="button" class="login-mode-link" @click="setP2pMode(!ui.p2pMode)">
						{{ ui.p2pMode ? 'Use local gateway instead' : 'Connect remotely via P2P' }}
					</button>
				</div>
			</form>
			<footer class="login-footer">
				<span>{{ appName }} v{{ appVersion }}</span>
				<span class="login-footer-sep" aria-hidden="true">&middot;</span>
				<span>Made by Victor</span>
			</footer>
		</div>
	</main>
	<main v-else class="app-shell" :class="{ 'dock-right': chatPosition === 'right', 'chat-collapsed': !dockExpanded, 'control-shell': ui.tab === 'live', 'landscape-control': landscapeControl, 'landscape-immersive': landscapeControl && ui.landscapeImmersive }" :style="dockStyle">
		<div class="app-body" :class="{ 'chat-page': ui.tab === 'chat', 'world-page': ui.tab === 'live' }">
		<header id="more-menu" class="topbar" :class="{ 'info-popover compact-session': compactControl, 'no-stats': !(ui.state.connected && !ui.offline) }" :popover="compactControl ? 'auto' : null" aria-label="Session and game settings">
			<div class="brand">
				<span class="connection" aria-label="Connection status">
					<span v-if="ui.offline" class="status-indicator offline error" role="status" :title="ui.connectionError"><span class="status-dot" aria-hidden="true"></span><span class="sr-only">{{ ui.connectionError }}</span></span>
					<span v-else-if="!ui.state.connected" class="status-indicator offline" role="status" title="Player offline"><span class="status-dot" aria-hidden="true"></span><span class="sr-only">Player offline</span></span>
					<span v-if="ui.state.connected && !ui.offline" class="game-status status-indicator" :class="{ paused: ui.state.paused || ui.state.worldPaused, running: !(ui.state.paused || ui.state.worldPaused) }" role="status" :title="ui.state.paused || ui.state.worldPaused ? 'Game Paused' : 'Game running'">
						<span class="status-dot" aria-hidden="true"></span>
						<span v-if="ui.state.paused || ui.state.worldPaused" class="sr-only">Game Paused</span>
						<span v-else class="sr-only">Game running</span>
					</span>
					<span v-if="ui.state.connected && !ui.offline && !ui.state.enabled" class="control-status sr-only" role="status">Controls disabled</span>
				</span>
				<strong class="brand-name">{{ appName }}</strong>
			</div>
			<div v-if="ui.state.connected && !ui.offline" class="top-stats">
				<button v-if="ui.state.player" class="text-button status-cycle" :class="{ 'hud-hidden': ui.dock.hudCollapsed }" type="button" aria-label="Cycle player status display" :title="hudCycleTitle" :data-status-mode="ui.dock.hudCollapsed ? 'off' : ui.dock.statusMode" @click="cycleHud" data-local-keys>
					<span v-if="!ui.guest && ui.state.protocolVersion >= 7" class="hotbar-icon top-hotbar-icon" aria-hidden="true">
						<img v-if="activeHotbarItem?.count && icons[activeHotbarItem.iconKey]" :src="icons[activeHotbarItem.iconKey]" alt="">
						<UiIcon v-else name="hand" />
						<span class="slot-index">{{ ui.state.player.selectedSlot + 1 }}</span>
					</span>
					<PlayerVitals :player="ui.state.player" />
					<span v-if="ui.dock.hudCollapsed" class="sr-only">HUD hidden. Next: compact.</span>
					<span v-else-if="ui.dock.statusMode === 'compact'" class="sr-only">Compact status. Next: normal.</span>
					<span v-else-if="ui.dock.statusMode === 'normal'" class="sr-only">Normal status. Next: hidden.</span>
					<span v-else class="sr-only">Status hidden. Next: hide HUD.</span>
				</button>
				<span v-if="ui.state.player" class="telemetry-divider" aria-hidden="true"></span>
				<div class="top-money" aria-label="Money"><strong v-if="moneyBalance">{{ moneyBalance }}</strong><strong v-else>Unavailable</strong></div>
			</div>
			<a v-if="!ui.guest && ui.globalSettings.checkForUpdates && ui.update.available" class="top-update-pill" :href="ui.update.releaseUrl" target="_blank" rel="noopener noreferrer" :title="`Update available: v${ui.update.latestVersion}${ui.update.latestPrerelease ? ' (Beta)' : ''}`" data-local-keys>
				<span class="top-update-dot" aria-hidden="true"></span>
				<span>v{{ ui.update.latestVersion }}</span>
				<span v-if="ui.update.latestPrerelease" class="update-beta-tag">Beta</span>
			</a>
			<button v-if="!ui.guest && activeConnectionCount > 1" class="top-connections" :class="{ 'has-guests': activeGuestCount > 0 }" type="button" :aria-label="connectionIndicatorLabel" :title="connectionIndicatorTitle" @click="openConnections" data-local-keys>
				<UiIcon name="users" />
				<span class="top-connections-count">{{ activeConnectionCount }}</span>
			</button>
			<button v-else-if="ui.guest && activeConnectionCount > 1" id="guest-connections-trigger" class="top-connections is-guest-trigger" :class="{ 'has-guests': activeGuestCount > 0 }" type="button" popovertarget="guest-connections-popover" :aria-label="connectionIndicatorLabel" :title="connectionIndicatorTitle" data-local-keys>
				<UiIcon name="users" />
				<span class="top-connections-count">{{ activeConnectionCount }}</span>
			</button>
			<div v-if="ui.guest && activeConnectionCount > 1" id="guest-connections-popover" class="connections-popover" popover="auto" role="group" aria-label="Connected users" data-local-keys>
				<div class="conn-pop-head">
					<UiIcon name="users" />
					<strong>{{ activeConnectionCount }} connected</strong>
				</div>
				<div class="conn-pop-rows">
					<div class="conn-pop-row">
						<span class="conn-pop-label">Owners</span>
						<strong class="conn-pop-value">{{ activeOwnerCount }}</strong>
					</div>
					<div class="conn-pop-row">
						<span class="conn-pop-label">Guests</span>
						<strong class="conn-pop-value is-guest">{{ activeGuestCount }}</strong>
					</div>
				</div>
			</div>
			<div id="header-session-controls"></div>
			<button v-if="!compactControl" id="app-menu-trigger" class="dock-toggle square-button menu-trigger" :class="{ 'has-alert': ui.offline || !ui.state.connected }" type="button" popovertarget="app-menu" aria-label="Menu" :title="ui.offline ? ui.connectionError : !ui.state.connected ? 'Player offline' : 'Menu'" data-local-keys><UiIcon name="menu" /><span v-if="ui.offline || !ui.state.connected" class="menu-alert-dot" aria-hidden="true"></span></button>
			<div id="app-menu" class="app-menu" :class="{ 'info-popover': !compactControl }" :popover="compactControl ? null : 'auto'" role="group" aria-label="Session menu" data-local-keys>
				<div class="menu-section menu-identity">
					<div class="menu-user">
						<strong v-if="ui.state.player">{{ ui.state.player.name }}</strong>
						<strong v-else>{{ appName }}</strong>
						<span v-if="ui.guest" class="menu-badge">Guest (read-only)</span>
					</div>
					<div class="menu-statuses">
						<span v-if="ui.offline" class="menu-status error"><span class="status-dot offline-dot" aria-hidden="true"></span>{{ ui.connectionError }}</span>
						<span v-else-if="!ui.state.connected" class="menu-status"><span class="status-dot offline-dot" aria-hidden="true"></span>Player offline</span>
						<span v-else-if="ui.state.paused || ui.state.worldPaused" class="menu-status paused-text"><span class="status-dot paused-dot" aria-hidden="true"></span>Game Paused</span>
						<span v-else class="menu-status"><span class="status-dot running-dot" aria-hidden="true"></span>Game running</span>
						<span v-if="ui.state.connected && !ui.offline && !ui.state.enabled" class="menu-status warn-text">Controls disabled</span>
						<button v-if="!ui.guest" class="menu-status menu-status-link" type="button" :title="connectionIndicatorTitle" @click="openConnections"><UiIcon name="users" /><span>{{ connectionIndicatorLabel }}</span></button>
						<span v-else class="menu-status menu-status-connections"><UiIcon name="users" /><span>{{ connectionIndicatorLabel }}</span></span>
					</div>
				</div>
				<div v-if="!ui.guest" class="menu-section menu-items">
					<button v-if="!ui.state.enabled" class="menu-item positive-item" type="button" :disabled="!ui.state.connected || ui.offline || ui.busy" @click="enable">
						<UiIcon name="controls" />
						<span class="menu-item-label">Enable controls</span>
					</button>
					<button v-if="ui.state.paused" class="menu-item positive-item" type="button" :disabled="!canAct" @click="act('resume-game')">
						<UiIcon name="play" />
						<span class="menu-item-label">Resume game</span>
					</button>
					<button v-else-if="ui.state.screen?.gameplay === true" class="menu-item" type="button" :disabled="!canAct || !updated" @click="act('pause-game')">
						<UiIcon name="pause" />
						<span class="menu-item-label">Pause game</span>
					</button>
					<button v-else class="menu-item" type="button" :disabled="!canHoldInput" @click="sendEscape">
						<UiIcon name="close" />
						<span class="menu-item-label">Close screen</span>
					</button>
					<button class="menu-item danger-item" type="button" @click="stop">
						<UiIcon name="stop" />
						<span class="menu-item-label">Stop</span>
					</button>
				</div>
				<div class="menu-section menu-items">
					<button class="menu-item" type="button" aria-label="Toggle chat panel" :aria-pressed="dockExpanded || ui.tab === 'chat'" @click="toggleChat" data-local-keys>
						<UiIcon name="chat" />
						<span class="menu-item-label">Chat panel</span>
						<span class="menu-switch" aria-hidden="true"></span>
					</button>
					<button v-if="ui.state.protocolVersion >= 6 && canWatchStream" class="menu-item pip-trigger" type="button" aria-label="Picture-in-picture" :aria-pressed="ui.pip" @click="togglePip" data-local-keys>
						<UiIcon name="pip" />
						<span class="menu-item-label">Picture-in-picture</span>
						<span class="menu-switch" aria-hidden="true"></span>
					</button>
					<button v-if="!ui.guest && ui.state.player && ui.state.protocolVersion >= 7" class="menu-item" type="button" aria-label="Toggle hotbar" :aria-pressed="!ui.dock.hudCollapsed" @click="editDock('hudCollapsed', !ui.dock.hudCollapsed)" data-local-keys>
						<span class="hotbar-icon menu-hotbar-icon">
							<img v-if="activeHotbarItem?.count && icons[activeHotbarItem.iconKey]" :src="icons[activeHotbarItem.iconKey]" alt="">
							<UiIcon v-else name="hand" />
							<span class="slot-index">{{ ui.state.player.selectedSlot + 1 }}</span>
						</span>
						<span class="menu-item-label">Hotbar</span>
						<span class="menu-item-state">{{ ui.dock.hudCollapsed ? 'Off' : 'On' }}</span>
					</button>
					<button v-if="ui.state.connected && !ui.offline && ui.state.player" class="menu-item" type="button" :aria-pressed="ui.dock.statusMode !== 'hidden'" @click="cycleStatus" data-local-keys>
						<img class="menu-sprite" :src="`${baseUrl}game/sprites/hud/heart/full.png`" alt="">
						<span class="menu-item-label">Player status</span>
						<span class="menu-item-state menu-state-cap">{{ ui.dock.statusMode }}</span>
					</button>
				</div>
				<div class="menu-section menu-items">
					<button class="menu-item" type="button" :aria-current="ui.tab === 'settings' ? 'page' : undefined" @click="openSettingsFromMenu()">
						<UiIcon name="settings" />
						<span class="menu-item-label">Settings</span>
					</button>
					<button class="menu-item danger-item" type="button" :title="'Log out of ' + appName" @click="disconnect">
						<UiIcon name="logout" />
						<span class="menu-item-label">Log out</span>
					</button>
				</div>
				<div class="menu-section menu-footer">
					<span>{{ appName }} v{{ appVersion }}</span>
					<span class="menu-footer-sep" aria-hidden="true">&middot;</span>
					<span>Made by Victor</span>
				</div>
			</div>
			<div v-show="compactControl" id="mobile-game-settings"></div>
		</header>
		<div v-if="!serverDisconnected" class="toolbar" :class="{ 'with-subnav': ui.tab === 'donutsmp' && onDonutSmp }">
			<nav aria-label="Remote views">
				<button v-for="tab in remoteTabs" :key="tab.id" class="nav-tab" :class="{ active: ui.tab === tab.id }" type="button" :aria-current="ui.tab === tab.id" @click="changeTab(tab.id)">
					<UiIcon :name="tab.icon || tab.id" />
					<span>{{ tab.label }}</span>
				</button>
			</nav>
			<button v-if="landscapeControl" class="nav-tab mobile-menu-trigger" type="button" aria-label="Fullscreen" title="Maximize game view" @click="toggleLandscapeFullscreen"><UiIcon name="expand-screen" /></button>
			<button v-if="compactControl" id="more-trigger" class="nav-tab mobile-menu-trigger" :class="{ 'has-alert': ui.offline || !ui.state.connected }" type="button" popovertarget="more-menu" aria-label="Menu" :title="ui.offline ? ui.connectionError : !ui.state.connected ? 'Player offline' : 'Session and game settings'"><UiIcon name="menu" /><span v-if="ui.offline || !ui.state.connected" class="menu-alert-dot" aria-hidden="true"></span></button>
		</div>
		<div v-if="landscapeControl && ui.landscapeImmersive" class="immersive-bar" data-local-keys>
			<button class="immersive-btn" type="button" aria-label="Exit fullscreen" title="Show navigation bar" @click="toggleLandscapeFullscreen"><UiIcon name="collapse" /></button>
			<button class="immersive-btn" :class="{ 'has-alert': ui.offline || !ui.state.connected }" type="button" popovertarget="more-menu" aria-label="Menu" :title="ui.offline ? ui.connectionError : !ui.state.connected ? 'Player offline' : 'Session and game settings'"><UiIcon name="menu" /><span v-if="ui.offline || !ui.state.connected" class="menu-alert-dot" aria-hidden="true"></span></button>
		</div>
		<div v-if="ui.offline && ui.connectionError" class="message-bar error" role="alert">{{ ui.connectionError }}</div>
		<div v-if="ui.journal.error" class="message-bar error" role="alert">{{ ui.journal.error }}</div>
		<div v-if="ui.error" class="message-bar error" role="alert"><span>{{ ui.error }}</span><button class="text-button" @click="ui.error = ''">Dismiss</button></div>
		<div v-if="ui.state.protocolVersion < 7" class="message-bar">Update the mod to show the full player HUD and crafting slots.</div>
		<div v-if="ui.notice" class="message-bar" role="status"><span>{{ ui.notice }}</span><button class="text-button" @click="ui.notice = ''">Dismiss</button></div>
		<div class="workspace" :class="{ 'with-sidebar': hasSidebar, 'board-workspace': boardView }">
			<ServerConnectView v-if="serverDisconnected" :state="ui.state" :guest="ui.guest" :busy="ui.busy" @join="joinServer" />
			<section v-else class="main-view" :class="{ 'interaction-blocked': boardView && ui.mode !== 'inspect' && interactionBlock }" :data-tap-mode="boardView ? ui.mode : null">
				<LiveView v-if="canWatchStream && (ui.tab === 'live' || pipActive)" ref="world-controls" :active="ui.tab === 'live'" :compact="compactControl" :orientation="ui.viewport.width > ui.viewport.height ? 'landscape' : 'portrait'" :pip="pipActive" :pip-docked="pipDocked" :can-dock-pip="dockExpanded" @toggle-pip-dock="setPipFloating(!ui.pipFloating)" @open-streaming="openLiveFromPip" @close-pip="setPip(false)" :remote="ui.remote" :state="ui.state" :guest="ui.guest" :offline="ui.offline" :busy="ui.busy" :active-task="activeTask" :enabled="canHoldInput" @stop="stop" @enable="enable" @resume-game="act('resume-game')" @error="ui.error = $event" @hotbar="selectHotbar" />
				<template v-if="ui.tab === 'donutsmp' && onDonutSmp">
					<div class="subnav-bar">
						<nav aria-label="DonutSMP views">
							<button v-for="tab in visibleDonutTabs" :key="tab.id" class="subnav-tab" :class="{ active: ui.donutTab === tab.id }" type="button" :aria-current="ui.donutTab === tab.id" @click="openDonutTab(tab.id)">
								<UiIcon :name="tab.id" />
								<span>{{ tab.label }}</span>
							</button>
						</nav>
					</div>
					<BuyView v-if="ui.donutTab === 'buy'" :state="ui.state" :icons="icons" :enabled="canAct" :route="ui.buyRoute" :load-market-stats="loadAuctionMarketStats" :load-market-icon="loadAuctionMarketIcon" :request-history="requestAuctionHistory" @search="searchAuction" @click-slot="clickAuctionSlot" @close="closeMenu" @sync-route="syncBuyUrl" @open-market="openBuyItemInMarket" />
					<SellView v-else-if="ui.donutTab === 'sell' && autoSellAvailable" :state="ui.state" :icons="icons" :config="ui.sellConfig" :run="ui.sell" :enabled="canAct" :available="canLaunchSell" :can-refresh-auction="canRefreshSellAuction" :can-refresh-market="canRefreshSellMarket" :can-skip-cooldown="canSkipSellCooldown" :load-market-quote="loadSellMarketQuote" :refresh-market-quote="refreshSellMarketQuote" :load-analytics="loadSellAnalytics" @refresh-auction="refreshSellAuction" @refresh-containers="refreshSellContainers" @update:containers="updateSellContainers" @skip-cooldown="skipSellCooldown" @settings-toggle="editSell('settingsOpen', $event)" @update:settings="editSell('settings', $event)" @update:directives="editSell('directives', $event)" @update:disabled-directive="updateDisabledDirective" @open-settings="openSettings('automation')" @open-market="openBuyItemInMarket" @toggle="toggleSelling" @resume="resumeSelling" @start="startSelling" @stop="stop" />
					<MarketView v-else-if="ui.donutTab === 'market'" :catalog="ui.market.catalog" :catalog-loading="ui.market.catalogLoading" :view="ui.market.view" :capture="ui.market.run.capture" :distributions="ui.market.distributions" :history="ui.market.history" :history-mode="ui.market.historyMode" :history-loading="ui.market.historyLoading" :last-item="ui.market.lastItem" @setting="editMarketView" @catalog="loadMarketCatalog" @browse="browseMarketItem" @close="closeMarketItem" @open-buy="openMarketItemInBuy" />
					<OrdersView v-else-if="ui.donutTab === 'orders'" :state="ui.state" :icons="icons" :selected="ui.orders.selected" :run="ui.orders.run" :enabled="canAct" :available="Boolean(ui.state.connected && !ui.offline && !ui.busy && !isRunning)" @command="act('command', { text: $event })" @click="clickOrder" @select="ui.orders.selected = $event" @collect="collectOrder" @resume="resumeOrderCollection" @stop="stop" @close="closeMenu" />
				</template>
				<AutoBuildView v-else-if="ui.tab === 'auto-build' && autoBuildAvailable"
					:run="ui.state.autoBuild" :supply="ui.buildSupply" :state="ui.state" :settings="ui.globalSettings"
					:active="buildActive" :can-start="canAct && !buildStartHint" :can-stop="ui.state.enabled && !ui.offline"
					:busy="ui.buildBusy" :saving="ui.settingsSaving" :start-hint="buildStartHint"
					@start="controlAutoBuild('start')" @pause="controlAutoBuild('pause')" @resume="controlAutoBuild('resume')"
					@stop="controlAutoBuild('stop')" @skip-material="controlAutoBuild('skip-material', ui.state.autoBuild?.materialsRequest)"
					@inspect="controlAutoBuild('inspect-containers', $event)" @setting="saveBuildSetting" />
				<template v-else-if="boardView">
					<div class="view-actions">
						<template v-if="containerOpen"><h1>{{ containerTitle }}</h1><button class="inv-btn" :disabled="!canHoldInput" @click="closeMenu"><UiIcon name="close" /><span>Close menu</span></button></template>
						<template v-else><h1>Inventory</h1><button v-if="inventoryOpen" class="inv-btn" :disabled="!canHoldInput" @click="closeMenu"><UiIcon name="close" /><span>Close inventory</span></button><button v-else class="inv-btn inv-btn-positive" :disabled="!canAct" @click="act('open-inventory')"><UiIcon name="inventory" /><span>Open inventory</span></button></template>
					</div>
					<div class="feedback-slot" :class="{ 'auto-collapse': containerOpen || ui.mode === 'inspect' }">
						<div class="interaction-feedback" :class="{ visible: onDonutSmp && auctionPage(ui.state.screen) !== null }" role="status"><span class="feedback-text"><span class="feedback-dot" aria-hidden="true"></span>Auction page detected. View the listings as a table on DonutSMP.</span><div class="feedback-actions"><button class="inv-btn inv-btn-sm inv-btn-accent" type="button" @click="viewAuctionAsTable(false)">View as table</button><button v-if="!ui.autoSwitchAuctionBuy" class="inv-btn inv-btn-sm" type="button" @click="viewAuctionAsTable(true)">Always view as table</button></div></div>
						<div class="interaction-feedback is-error" :class="{ visible: ui.mode !== 'inspect' && interactionBlock === 'disconnected' }" role="status" aria-label="Inventory interaction status"><span class="feedback-text"><span class="feedback-dot" aria-hidden="true"></span>Interaction unavailable: reconnect to the client first.</span></div>
						<div class="interaction-feedback is-error" :class="{ visible: ui.mode !== 'inspect' && interactionBlock === 'running' }" role="status" aria-label="Inventory interaction status"><span class="feedback-text"><span class="feedback-dot" aria-hidden="true"></span>Interaction unavailable while an automated task is running.</span><button class="inv-btn inv-btn-sm inv-btn-danger" @click="stop">Stop</button></div>
						<div class="interaction-feedback" :class="{ visible: ui.mode !== 'inspect' && interactionBlock === 'disabled' }" role="status" aria-label="Inventory interaction status"><span class="feedback-text"><span class="feedback-dot" aria-hidden="true"></span>Controls are disabled. Enable controls to interact with items.</span><button class="inv-btn inv-btn-sm inv-btn-positive" :disabled="ui.busy" @click="enable">Enable controls</button></div>
						<div class="interaction-feedback" :class="{ visible: ui.mode !== 'inspect' && interactionBlock === 'outdated' }" role="status" aria-label="Inventory interaction status"><span class="feedback-text"><span class="feedback-dot" aria-hidden="true"></span>Update the mod to use Interact mode.</span></div>
						<div class="interaction-feedback" :class="{ visible: ui.mode !== 'inspect' && interactionBlock === 'closed' }" role="status" aria-label="Inventory interaction status"><span class="feedback-text"><span class="feedback-dot" aria-hidden="true"></span>Inventory is closed.</span></div>
						<div class="interaction-feedback" :class="{ visible: ui.mode !== 'inspect' && interactionBlock === 'busy' }" role="status" aria-label="Inventory interaction status"><span class="feedback-text"><span class="feedback-dot" aria-hidden="true"></span>Waiting for the current action to finish.</span></div>
						<div class="interaction-feedback ready" :class="{ visible: ui.mode !== 'inspect' && inventoryOpen && !interactionBlock }" role="status" aria-label="Inventory interaction status"><span class="feedback-text"><span class="feedback-dot" aria-hidden="true"></span>Inventory is open and ready.</span></div>
					</div>
					<section v-if="containerOpen" class="game-panel board-panel container-panel">
						<SlotGrid v-if="containerSlots.length" :items="containerSlots" :icons="icons" label="Container slots" :selected="selectedSlot" layout @select="selectItem" @activate="activateItem" @secondary="rightClickItem" :native="ui.mode === 'interact'" :tooltips="!ui.state.screen?.carried.count && !ui.gesture" :dragged="draggedSlots" @gesture="beginGesture" />
						<div v-if="ui.state.screen.buttons.length" class="menu-buttons"><button v-for="button in ui.state.screen.buttons" :key="button.id" class="inv-btn" :disabled="!canAct || !button.active" @click="act('press-button', { button: button.id, label: button.label })">{{ button.label }}</button></div>
						<h2 class="inventory-label">Inventory</h2>
						<SlotGrid v-if="playerSlots.length" :items="playerSlots" :icons="icons" label="Player inventory slots" :selected="selectedSlot" :equipped-index="ui.state.player.selectedSlot" layout @select="selectItem" @activate="activateItem" @secondary="rightClickItem" :native="ui.mode === 'interact'" :tooltips="!ui.state.screen?.carried.count && !ui.gesture" :dragged="draggedSlots" @gesture="beginGesture" />
					</section>
					<section v-else class="game-panel board-panel inventory-panel" :class="{ 'inventory-closed': !inventoryOpen }">
						<InventoryTop :items="ui.state.inventoryTop || []" :icons="icons" :player-name="ui.state.player.name" :selected="selectedSlot" @select="selectItem" @activate="activateItem" @secondary="rightClickItem" :native="ui.mode === 'interact'" :tooltips="!ui.state.screen?.carried.count && !ui.gesture" :dragged="draggedSlots" @gesture="beginGesture" />
						<div class="inventory-slots"><h2>Inventory</h2><SlotGrid :items="backpack" :icons="icons" label="Backpack" :selected="selectedSlot" @select="selectItem" @activate="activateItem" @secondary="rightClickItem" :native="ui.mode === 'interact'" :tooltips="!ui.state.screen?.carried.count && !ui.gesture" :dragged="draggedSlots" @gesture="beginGesture" /><div class="hotbar-row"><SlotGrid :items="hotbar" :icons="icons" label="Hotbar" :selected="selectedSlot" :equipped-index="ui.state.player.selectedSlot" hotbar @select="selectItem" @activate="activateItem" @secondary="rightClickItem" :native="ui.mode === 'interact'" :tooltips="!ui.state.screen?.carried.count && !ui.gesture" :dragged="draggedSlots" @gesture="beginGesture" /></div></div>
					</section>
					<div v-if="!ui.guest" class="interaction-bar" role="group" aria-label="Click mode">
						<button v-for="mode in modes" :key="mode.id" class="mode-btn" :class="{ active: ui.mode === mode.id }" type="button" :aria-pressed="ui.mode === mode.id" :disabled="mode.id === 'interact' && ui.state.protocolVersion < 5" @click="setMode(mode.id)">
							<UiIcon :name="mode.id" />
							<span>{{ mode.label }}</span>
						</button>
					</div>
					<p class="board-help"><span v-if="ui.mode === 'interact'">Interact: left/right click, drag stacks, Shift-click, and double-click. Hover a slot and press 1-9 to swap, or Q to drop (Ctrl+Q for a stack).</span><span v-else-if="ui.mode === 'inspect'">Select an item to inspect it. Double-click for a left click; right-click for a right click.</span><span v-else-if="ui.mode === 'left'">Left-click mode: select a source, then a destination to move items.</span><span v-else-if="ui.mode === 'right'">Right-click mode: split a stack or place one item.</span><span v-else>Shift-click mode: transfer a stack between inventories.</span></p>
				</template>
				<section v-else-if="ui.tab === 'chat'" class="chat-view">
					<header class="chat-view-header">
						<div class="chat-view-title">
							<h1>Live chat</h1>
							<span class="chat-view-meta">{{ ui.journal.entries.length }} entries</span>
						</div>
						<ChatFilters :filters="ui.chatFilters" @filter="setChatFilter" />
					</header>
					<ChatLog :messages="ui.journal.entries" :filters="ui.chatFilters" :has-more="ui.journal.hasMore" :loading-more="ui.journal.loadingOlder" @load-more="loadOlderJournal" />
					<form class="composer chat-page-composer" @submit.prevent="sendMessage">
						<ChatSuggestions :open="ui.chatInputFocused && chatSuggestions.open" :items="chatSuggestions.items" :selected="chatSuggestions.selected" :usage="chatSuggestions.usage" :mobile="isMobileLayout" @select="index => applyChatSuggestion(index, chatPageInput)" @hover="index => chatSuggestions.selected = index" />
						<ChatBlocker :blocker="ui.chatInputFocused ? chatBlocker : null" :busy="ui.busy" :mobile="isMobileLayout" @resolve="resolveChatBlocker(chatPageInput)" />
						<div v-if="isMobileLayout && ui.chatInputFocused" class="chat-history-bar" role="group" aria-label="Command history">
							<button type="button" class="history-btn" aria-label="Previous command" title="Previous command" :disabled="!canChatHistoryUp" @pointerdown.prevent @mousedown.prevent @click="stepChatHistory(-1, chatPageInput)"><UiIcon name="collapse" /></button>
							<button type="button" class="history-btn" aria-label="Next command" title="Next command" :disabled="!canChatHistoryDown" @pointerdown.prevent @mousedown.prevent @click="stepChatHistory(1, chatPageInput)"><UiIcon name="expand" /></button>
						</div>
						<div class="chat-composer-field">
							<label class="sr-only" for="chat-text">Message or slash command</label>
							<input ref="chat-page-input" id="chat-text" :value="ui.message" maxlength="256" placeholder="Message or /command" :disabled="!canTypeChat" autocomplete="off" @focus="ui.chatInputFocused = true; handleChatCursor($event.target)" @blur="ui.chatInputFocused = false; closeChatSuggestions()" @click="handleChatCursor($event.target)" @keydown="handleChatKeydown($event, chatPageInput)" @input="setChatMessage($event.target.value, $event.target)">
							<button class="chat-composer-send" :disabled="!canAct || Boolean(chatBlocker) || !ui.message.trim()" @pointerdown.prevent @mousedown.prevent>Send</button>
						</div>
					</form>
				</section>
				<section v-show="ui.tab === 'settings'" class="settings-panel" aria-labelledby="settings-title">
					<header class="cp-hero">
						<div class="cp-hero-top">
							<div class="cp-hero-identity">
								<span class="cp-hero-emblem" aria-hidden="true"><UiIcon name="settings" /></span>
								<div class="cp-hero-heading">
									<h1 id="settings-title">Settings</h1>
									<div class="cp-hero-sub">
										<span v-if="ui.state.player" class="cp-hero-player">{{ ui.state.player.name }}</span>
										<span v-if="ui.state.player" class="cp-hero-sep" aria-hidden="true">&middot;</span>
										<span>{{ ui.guest ? 'Guest (read-only)' : 'Owner session' }}</span>
									</div>
								</div>
							</div>
							<span v-if="ui.offline" class="cp-status-pill is-error"><span class="cp-dot" aria-hidden="true"></span>Offline</span>
							<span v-else-if="!ui.state.connected" class="cp-status-pill is-error"><span class="cp-dot" aria-hidden="true"></span>Player offline</span>
							<span v-else-if="ui.state.paused || ui.state.worldPaused" class="cp-status-pill is-warn"><span class="cp-dot" aria-hidden="true"></span>Paused</span>
							<span v-else-if="!ui.state.enabled" class="cp-status-pill is-warn"><span class="cp-dot" aria-hidden="true"></span>Controls disabled</span>
							<span v-else class="cp-status-pill is-online"><span class="cp-dot" aria-hidden="true"></span>Ready</span>
						</div>
						<div class="cp-hero-bar">
							<p v-if="ui.guest" class="muted cp-guest-note">Guest access is read-only. Session and security controls are hidden.</p>
							<Teleport v-else defer to="#header-session-controls" :disabled="ui.tab === 'settings'">
								<div class="session-controls">
									<div class="session-actions" :class="{ confirming: ui.confirmStop }">
										<template v-if="ui.confirmStop">
											<button class="game-button stop-button confirm-stop-button" type="button" aria-label="Stop" @click="confirmStopNow"><span>Stop</span></button>
											<button class="game-button cancel-stop-button" type="button" @click="cancelStopConfirm"><span>Cancel</span></button>
										</template>
										<template v-else>
											<span class="session-group session-group-game">
												<button v-if="ui.state.paused" class="game-button resume-button" type="button" aria-label="Resume game" title="Resume game" :disabled="!canAct" @click="act('resume-game')"><UiIcon name="play" /><span>Resume game</span></button>
												<button v-else-if="ui.state.screen?.gameplay === true" class="game-button" type="button" aria-label="Pause game" title="Pause game" :disabled="!canAct || !updated" @click="act('pause-game')"><UiIcon name="pause" /><span>Pause game</span></button>
												<button v-else class="game-button close-screen-button" type="button" aria-label="Close screen" title="Close screen" :disabled="!canHoldInput" @click="sendEscape"><UiIcon name="close" /><span>Close screen</span></button>
												<button v-if="ui.state.connected" class="game-button disconnect-button" type="button" aria-label="Disconnect from server" title="Disconnect from server" :disabled="ui.offline || ui.busy" @click="disconnectGame"><UiIcon name="disconnect" /><span>Disconnect</span></button>
											</span>
											<span class="session-group-divider" aria-hidden="true"></span>
											<span class="session-group session-group-mod">
												<button v-if="!ui.state.enabled" class="game-button enable-button" type="button" aria-label="Enable controls" title="Enable controls" :disabled="!ui.state.connected || ui.offline || ui.busy" @click="enable"><UiIcon name="controls" /><span>Enable controls</span></button>
												<button class="game-button stop-button" type="button" aria-label="Stop" title="Stop" @click="requestStop"><UiIcon name="stop" /><span>Stop</span></button>
											</span>
										</template>
									</div>
								</div>
							</Teleport>
						</div>
					</header>
					<div class="cp-layout">
						<aside class="cp-rail">
							<nav class="cp-nav" aria-label="Settings sections">
								<button v-for="item in settingsNavItems" :key="item.id" type="button" class="cp-nav-item" :class="{ active: activeSettingsSection === item.id }" :aria-current="activeSettingsSection === item.id ? 'page' : undefined" @click="openSettings(item.id)">
									<UiIcon :name="item.icon" />
									<span class="cp-nav-text">
										<span class="cp-nav-label">{{ item.label }}</span>
										<span class="cp-nav-sub">{{ item.subtitle }}</span>
									</span>
									<span v-if="item.badge" class="cp-nav-badge" :class="item.badgeClass">{{ item.badge }}</span>
								</button>
							</nav>
							<footer class="cp-rail-credit">
								<span>{{ appName }} v{{ appVersion }}</span>
								<span>Made by Victor</span>
							</footer>
						</aside>
						<div class="cp-content">
							<div v-if="activeSettingsSection === 'general'" class="cp-group">
								<div id="cp-containers" class="cp-card">
									<div class="cp-card-header">
										<div class="cp-card-title">
											<UiIcon name="inventory" class="cp-card-icon" />
											<h2>Containers</h2>
										</div>
										<span class="cp-card-meta">This browser</span>
									</div>
									<div class="cp-card-body cp-settings-list">
										<label class="cp-setting-row cp-toggle-row" for="cp-auto-switch-container">
											<span class="cp-setting-info">
												<span class="cp-setting-title">Auto-switch on Live</span>
												<span class="cp-setting-desc">Switch to Inventory when a container opens on the Live tab, and return when closed.</span>
											</span>
											<span class="cp-switch-wrap">
												<input id="cp-auto-switch-container" class="cp-toggle-input" type="checkbox" :checked="ui.autoSwitchContainer" @change="setAutoSwitchContainer($event.target.checked)">
												<span class="cp-switch" aria-hidden="true"></span>
											</span>
										</label>
										<label class="cp-setting-row cp-toggle-row" for="cp-auto-switch-auction-buy">
											<span class="cp-setting-info">
												<span class="cp-setting-title">Auto-open Buy Auction for auction pages</span>
												<span class="cp-setting-desc">When an auction page opens, switch straight to Buy Auction instead of Inventory and return when closed.</span>
											</span>
											<span class="cp-switch-wrap">
												<input id="cp-auto-switch-auction-buy" class="cp-toggle-input" type="checkbox" :checked="ui.autoSwitchAuctionBuy" @change="setAutoSwitchAuctionBuy($event.target.checked)">
												<span class="cp-switch" aria-hidden="true"></span>
											</span>
										</label>
										<div class="cp-setting-row">
											<span class="cp-setting-info">
												<span class="cp-setting-title" id="cp-buy-confirm-label">Auction purchase confirmation</span>
												<span class="cp-setting-desc">Choose whether clicking Buy on Auction opens a confirmation dialog or switches to Inventory.</span>
											</span>
											<div class="cp-segmented" role="group" aria-labelledby="cp-buy-confirm-label">
												<button type="button" class="cp-seg-btn" :class="{ active: ui.buyConfirmMode === 'inventory' }" :aria-pressed="ui.buyConfirmMode === 'inventory'" @click="setBuyConfirmMode('inventory')">Inventory</button>
												<button type="button" class="cp-seg-btn" :class="{ active: ui.buyConfirmMode === 'dialog' }" :aria-pressed="ui.buyConfirmMode === 'dialog'" @click="setBuyConfirmMode('dialog')">Dialog</button>
											</div>
										</div>
									</div>
								</div>
								<div id="cp-preferences" class="cp-card">
									<div class="cp-card-header">
										<div class="cp-card-title">
											<UiIcon name="refresh" class="cp-card-icon" />
											<h2>Preferences</h2>
										</div>
										<span class="cp-card-meta">This browser</span>
									</div>
									<div class="cp-card-body cp-settings-list">
										<label class="cp-setting-row cp-toggle-row" for="cp-show-settings-tab">
											<span class="cp-setting-info">
												<span class="cp-setting-title">Show Settings tab</span>
												<span class="cp-setting-desc">Pin Settings in the main navigation bar instead of only in the menu.</span>
											</span>
											<span class="cp-switch-wrap">
												<input id="cp-show-settings-tab" class="cp-toggle-input" type="checkbox" :checked="ui.showSettingsTab" @change="setShowSettingsTab($event.target.checked)">
												<span class="cp-switch" aria-hidden="true"></span>
											</span>
										</label>
										<div class="cp-setting-row">
											<span class="cp-setting-info">
												<span class="cp-setting-title">Reset all preferences</span>
												<span class="cp-setting-desc">Restores layout, dock, PiP, Control, and display preferences to defaults without deleting market history, bookmarks, Auto Sell config, or touch layouts.</span>
											</span>
											<div v-if="ui.confirmResetPrefs" class="cp-reset-actions">
												<button type="button" class="inv-btn" @click="ui.confirmResetPrefs = false">Cancel</button>
												<button type="button" class="inv-btn inv-btn-danger" @click="resetAllPreferences">Confirm reset</button>
											</div>
											<button v-else type="button" class="inv-btn" @click="ui.confirmResetPrefs = true">Reset defaults</button>
										</div>
									</div>
								</div>
								<div v-if="!ui.guest" id="cp-updates" class="cp-card">
									<div class="cp-card-header">
										<div class="cp-card-title">
											<UiIcon name="refresh" class="cp-card-icon" />
											<h2>Updates</h2>
										</div>
										<span v-if="ui.update.available && ui.globalSettings.checkForUpdates" class="update-status-pill">Update available</span>
										<span v-else-if="ui.update.latestVersion && !ui.update.available" class="cp-card-meta">Up to date</span>
										<span v-else class="cp-card-meta">GitHub Releases</span>
									</div>
									<div class="cp-card-body cp-settings-list">
										<label class="cp-setting-row cp-toggle-row" for="cp-check-updates">
											<span class="cp-setting-info">
												<span class="cp-setting-title">Check for updates</span>
												<span class="cp-setting-desc">Check GitHub Releases for new versions on startup and show a link when an update is available.</span>
											</span>
											<span class="cp-switch-wrap">
												<input id="cp-check-updates" class="cp-toggle-input" type="checkbox" :checked="ui.globalSettings.checkForUpdates" :disabled="ui.settingsSaving" @change="saveGlobalSettings({ checkForUpdates: $event.target.checked })">
												<span class="cp-switch" aria-hidden="true"></span>
											</span>
										</label>
										<label class="cp-setting-row cp-toggle-row cp-nested-row" for="cp-include-prerelease">
											<span class="cp-setting-info">
												<span class="cp-setting-title">Include pre-release (beta) versions</span>
												<span class="cp-setting-desc">Include beta pre-releases when checking for updates.</span>
											</span>
											<span class="cp-switch-wrap">
												<input id="cp-include-prerelease" class="cp-toggle-input" type="checkbox" :checked="ui.globalSettings.includePrerelease" :disabled="ui.settingsSaving || !ui.globalSettings.checkForUpdates" @change="saveGlobalSettings({ includePrerelease: $event.target.checked })">
												<span class="cp-switch" aria-hidden="true"></span>
											</span>
										</label>
										<div class="update-details-block">
											<div class="update-detail-row">
												<span>Current version</span>
												<strong>v{{ ui.update.currentVersion || appVersion }}</strong>
											</div>
											<div class="update-detail-row">
												<span>Latest version</span>
												<a v-if="ui.update.latestVersion" class="update-version-link" :class="{ 'is-available': ui.update.available }" :href="ui.update.releaseUrl" target="_blank" rel="noopener noreferrer">
													<span>v{{ ui.update.latestVersion }}</span>
													<span v-if="ui.update.latestPrerelease" class="update-beta-tag">Beta</span>
												</a>
												<strong v-else>Not checked</strong>
											</div>
											<div class="update-detail-row">
												<span>Last checked</span>
												<strong>{{ formatUpdateTime(ui.update.checkedAt) }}</strong>
											</div>
											<p v-if="ui.update.error" class="update-error" role="status">{{ ui.update.error }}</p>
											<div class="update-actions">
												<button type="button" class="inv-btn" :disabled="ui.update.checking" @click="checkForUpdatesNow">{{ ui.update.checking ? 'Checking...' : 'Check for Updates' }}</button>
												<a v-if="ui.update.available" class="inv-btn inv-btn-accent" :href="ui.update.releaseUrl" target="_blank" rel="noopener noreferrer">View Update</a>
											</div>
										</div>
									</div>
								</div>
							</div>
							<div v-else-if="activeSettingsSection === 'automation'" class="cp-group">
								<div id="cp-features" class="cp-card">
									<div class="cp-card-header">
										<div class="cp-card-title">
											<UiIcon name="sell" class="cp-card-icon" />
											<h2>Auto Sell</h2>
										</div>
										<span class="cp-card-meta">Global</span>
									</div>
									<div class="cp-card-body cp-settings-list">
										<label class="cp-setting-row cp-toggle-row" for="cp-auto-sell-enabled">
											<span class="cp-setting-info">
												<span class="cp-setting-title">Enable Auto Sell tab</span>
												<span class="cp-setting-desc">Show the DonutSMP Auto Sell tab for automated auction listing across all devices.</span>
											</span>
											<span class="cp-switch-wrap">
												<input id="cp-auto-sell-enabled" class="cp-toggle-input" type="checkbox" :checked="ui.autoSellEnabled" :disabled="ui.guest" @change="setAutoSellEnabled($event.target.checked)">
												<span class="cp-switch" aria-hidden="true"></span>
											</span>
										</label>
										<p class="cp-warning" role="note"><strong>Use at your own risk:</strong> Auto Sell is technically against DonutSMP rules and can get your account banned. Although it only automates routine actions you can do manually in-game as a minor convenience and quality-of-life feature rather than providing a significant advantage, enabling it is entirely at your own risk.</p>
									</div>
								</div>
								<div v-if="!ui.guest" class="cp-card">
									<div class="cp-card-body cp-settings-list">
										<label class="cp-setting-row cp-toggle-row">
											<span class="cp-setting-info"><span class="cp-setting-title">Enable Auto Build tab</span></span>
											<span class="cp-switch-wrap">
												<input class="cp-toggle-input" type="checkbox" :checked="ui.globalSettings.autoBuildEnabled"
													:disabled="ui.settingsSaving || buildActive" @change="saveBuildSetting('autoBuildEnabled', $event.target.checked)">
												<span class="cp-switch" aria-hidden="true"></span>
											</span>
										</label>
									</div>
								</div>
								<SellTimingSettings v-if="!ui.guest" :timing="ui.sell.timing" :disabled="ui.sell.running || ui.sell.starting || ui.sell.refreshingAuction" @update:timing="editSell('timing', $event)" />
							</div>
							<div v-else-if="activeSettingsSection === 'connections' && !ui.guest" class="cp-group">
								<GuestAccessPanel section="connections" :settings="ui.globalSettings" :access="ui.access" :ip-guard="ui.ipGuard" :your-ip="ui.yourIp" :your-conn-id="ui.yourConnId" :history-search="ui.settingsHistorySearch" :saving="ui.settingsSaving" :lookup-ip="lookupIp" @update="saveGlobalSettings" @disconnect-guest="disconnectGuest" @disconnect-all-guests="disconnectAllGuests" @block-ip="blockIp" @unblock-ip="unblockIp" @load-more="loadOlderAccess" @update:history-search="ui.settingsHistorySearch = $event" @filter-history-ip="filterHistoryIp" />
							</div>
							<div v-else-if="activeSettingsSection === 'security' && !ui.guest" class="cp-group">
								<SecurityAccessPanel :settings="ui.globalSettings" :network="ui.network" :saving="ui.settingsSaving" :saving-host="ui.savingHost" :saving-password="ui.savingPassword" @update-settings="saveGlobalSettings" @change-host="changeGatewayHost" @change-password="changeOwnerPassword" @open-remote="openSettings('remote')" />
								<GuestAccessPanel section="security" :settings="ui.globalSettings" :access="ui.access" :ip-guard="ui.ipGuard" :your-ip="ui.yourIp" :your-conn-id="ui.yourConnId" :history-search="ui.settingsHistorySearch" :saving="ui.settingsSaving" :lookup-ip="lookupIp" @update="saveGlobalSettings" @disconnect-guest="disconnectGuest" @disconnect-all-guests="disconnectAllGuests" @block-ip="blockIp" @unblock-ip="unblockIp" @load-more="loadOlderAccess" @update:history-search="ui.settingsHistorySearch = $event" @filter-history-ip="filterHistoryIp" @open-connections="openSettings('connections')" />
							</div>
							<div v-else-if="activeSettingsSection === 'remote' && !ui.guest" class="cp-group">
								<RemoteAccessPanel :settings="ui.globalSettings" :p2p="ui.p2p" :saving="ui.settingsSaving" @update="saveGlobalSettings" @rotate="rotateP2pRoom" />
							</div>
							<footer class="cp-footer">
								<span>{{ appName }} v{{ appVersion }}</span>
								<span class="cp-footer-sep" aria-hidden="true">&middot;</span>
								<span>Made by Victor</span>
							</footer>
						</div>
					</div>
				</section>
			</section>
			<aside v-if="hasSidebar" class="side-view">
				<section v-if="ui.selected && boardView" class="item-inspector">
					<div class="inspector-header"><h2>Selected item</h2><button class="inv-btn inv-btn-icon" type="button" aria-label="Clear selection" @click="ui.selected = null"><UiIcon name="close" /></button></div>
					<div class="inspector-body">
						<div class="selected-item">
							<span class="selected-slot"><img v-if="icons[ui.selected.iconKey]" :src="icons[ui.selected.iconKey]" alt=""></span>
							<div class="selected-meta"><h3 v-if="ui.selected.count > 0">{{ ui.selected.name }}</h3><h3 v-else>Empty slot</h3><p>Count: {{ ui.selected.count }}</p></div>
						</div>
						<div class="minecraft-tooltip"><TooltipLines :item="ui.selected" /></div>
						<p v-if="selectionStale" class="inspector-stale">This slot changed. Select it again before acting.</p>
						<div v-if="selectedSlot !== undefined" class="item-actions">
							<button class="inv-btn" type="button" :disabled="!canClick" @click="clickSelected('left')">Left click</button>
							<button class="inv-btn" type="button" :disabled="!canClick" @click="clickSelected('right')">Right click</button>
							<button class="inv-btn" type="button" :disabled="!canClick" @click="clickSelected('quick-move')">Shift click</button>
							<button class="inv-btn" type="button" :disabled="!canClick || !ui.selected.count || !updated" @click="clickSelected('drop-one')">Drop one</button>
							<button class="inv-btn inv-btn-danger" type="button" :disabled="!canClick || !ui.selected.count || !updated" @click="ui.confirmDrop = true">Drop stack</button>
						</div>
						<div v-if="ui.confirmDrop" class="drop-confirm">
							<p>Drop the entire selected stack?</p>
							<div class="drop-confirm-actions">
								<button class="inv-btn" type="button" @click="ui.confirmDrop = false">Cancel</button>
								<button class="inv-btn inv-btn-danger" type="button" :disabled="!canClick" @click="dropStack">Drop {{ ui.selected.count }} items</button>
							</div>
						</div>
						<div v-if="selectedSlot !== undefined" class="hotbar-swap" role="group" aria-labelledby="hotbar-swap-label">
							<span id="hotbar-swap-label">Swap with hotbar</span>
							<div class="swap-slots">
								<button v-for="slot in 9" :key="slot" class="swap-slot-btn" :class="{ equipped: ui.state.player?.selectedSlot === slot - 1 }" type="button" :aria-label="'Swap with hotbar slot ' + slot" :disabled="!canClick || !!interactionBlock" @click="clickSelected('swap', slot - 1)">{{ slot }}</button>
							</div>
						</div>
					</div>
				</section>
			</aside>
		</div>
		</div>
		<div class="chat-dock" :class="{ 'with-pip': pipDocked }">
			<ChatDock v-if="dockExpanded" ref="chat-dock" :position="chatPosition" :dock="ui.dock" :messages="ui.journal.entries" :filters="ui.chatFilters" :message="ui.message" :suggestions="chatSuggestions" :blocker="chatBlocker" :busy="ui.busy" :enabled="canTypeChat" :can-send="canAct && !chatBlocker" :can-pip="ui.state.protocolVersion >= 6 && ui.tab !== 'live' && canWatchStream" :pip="ui.pip" :mobile="isMobileLayout" :can-history-up="canChatHistoryUp" :can-history-down="canChatHistoryDown" :has-more="ui.journal.hasMore" :loading-more="ui.journal.loadingOlder" @change="editDock" @resize="(key, value) => ui.dock[key] = value" @save="saveDock" @full="changeTab('chat')" @filter="setChatFilter" @message="setChatMessage" @history="stepChatHistory" @keydown-chat="handleChatKeydown" @cursor="handleChatCursor" @apply-suggestion="applyChatSuggestion" @hover-suggestion="index => chatSuggestions.selected = index" @close-suggestions="closeChatSuggestions" @resolve-blocker="resolveChatBlocker" @load-more="loadOlderJournal" @send="sendMessage" @toggle-pip="togglePip" />
			<div v-show="pipDocked" id="pip-dock" class="pip-dock"></div>
		</div>
		<div v-if="ui.tab !== 'chat' && !compactControl && !dockExpanded && ui.chatFilters.chat && visibleChatOverlay.length" class="chat-overlay" aria-label="New messages" role="log" aria-live="polite"><div v-for="message in visibleChatOverlay" :key="message.id" class="chat-toast"><ChatMessage :message="message" /></div></div>
		<PlayerHud v-if="ui.state.player && ui.state.protocolVersion >= 7 && !ui.dock.hudCollapsed" :player="ui.state.player" :items="hotbar" :icons="icons" :offhand="offhand" :enabled="canHoldInput && ui.state.screen?.gameplay === true" :status-mode="hudStatusMode" @select="selectHotbar" @collapse="editDock('hudCollapsed', true)" />
		<Teleport to="body"><div v-if="boardView && ui.mode === 'interact' && ui.state.screen?.carried.count" class="carried-cursor" :style="{ left: ui.pointerX + 'px', top: ui.pointerY + 'px' }"><img v-if="icons[ui.state.screen.carried.iconKey]" :src="icons[ui.state.screen.carried.iconKey]" alt=""><span>{{ ui.state.screen.carried.count }}</span></div></Teleport>
		<dialog ref="buy-confirm-dialog" class="buy-confirm-dialog" aria-labelledby="buy-confirm-title" @cancel.prevent="cancelBuyConfirm">
			<template v-if="buyConfirmDialogVisible">
				<header class="buy-confirm-header">
					<h2 id="buy-confirm-title">{{ containerTitle }}</h2>
					<button class="inv-btn inv-btn-icon" type="button" aria-label="Close confirmation dialog" :disabled="!canHoldInput" @click="cancelBuyConfirm"><UiIcon name="close" /></button>
				</header>
				<div v-if="ui.buyConfirmDialog.listing" class="buy-confirm-summary">
					<span v-if="icons[ui.buyConfirmDialog.listing.iconKey]" class="buy-confirm-icon"><img :src="icons[ui.buyConfirmDialog.listing.iconKey]" alt=""></span>
					<div class="buy-confirm-meta">
						<strong>{{ ui.buyConfirmDialog.listing.name }}</strong>
						<span>Qty {{ ui.buyConfirmDialog.listing.quantity }} &middot; ${{ ui.buyConfirmDialog.listing.rawPrice }}</span>
					</div>
				</div>
				<div class="buy-confirm-body">
					<section class="game-panel board-panel buy-confirm-panel">
						<SlotGrid v-if="containerSlots.length" :items="containerSlots" :icons="icons" label="Purchase confirmation slots" layout local-tooltip :tooltips="true" :disabled="!canAct" @select="clickBuyConfirmSlot" />
					</section>
					<p class="buy-confirm-hint">Click Confirm below or click any slot in the menu above.</p>
				</div>
				<footer class="buy-confirm-footer">
					<button class="inv-btn inv-btn-sm buy-confirm-inv-btn" type="button" title="Open in Inventory tab" @click="openBuyConfirmInInventory"><UiIcon name="inventory" /><span>Inventory</span></button>
					<button class="inv-btn" type="button" :disabled="!canHoldInput" @click="cancelBuyConfirm">Cancel</button>
					<button v-if="buyConfirmSlot" class="inv-btn inv-btn-positive" type="button" :disabled="!canAct" @click="clickBuyConfirmSlot(buyConfirmSlot)">Confirm purchase</button>
				</footer>
			</template>
		</dialog>
		<div class="body-overlay">
			<div v-if="ui.state.screen?.carried.count && boardView" class="cursor-strip" role="status"><img v-if="icons[ui.state.screen.carried.iconKey]" :src="icons[ui.state.screen.carried.iconKey]" alt=""><strong>On cursor: {{ ui.state.screen.carried.name }} x{{ ui.state.screen.carried.count }}</strong><button class="inv-btn inv-btn-sm" type="button" :disabled="!canHoldInput" @click="closeMenu">Cancel / close (Esc)</button></div>
			<div v-if="!ui.guest && ui.accessToasts.length" class="access-toast-stack" aria-label="Connection notifications" role="status" aria-live="polite" @pointerenter="setAccessToastHover(true)" @pointerleave="setAccessToastHover(false)">
				<button v-for="toast in ui.accessToasts" :key="toast.id" type="button" class="access-toast" :class="toast.tone" title="View connection history" @click="openConnectionToast">
					<span class="access-toast-icon" aria-hidden="true"><UiIcon :name="toast.icon" /></span>
					<div class="access-toast-body">
						<div class="access-toast-head">
							<strong class="access-toast-action">{{ toast.action }}</strong>
							<div class="access-toast-badges">
								<span v-if="toast.isP2p" class="access-toast-p2p">P2P</span>
								<span class="access-toast-role" :class="toast.role">{{ toast.role === 'guest' ? 'Guest' : 'Owner' }}</span>
							</div>
						</div>
						<span v-if="toast.agent" class="access-toast-agent">{{ toast.agent }}</span>
					</div>
				</button>
			</div>
		</div>
	</main>
</template>

<script setup>
import { computed, onMounted, onUnmounted, reactive, markRaw, useTemplateRef, nextTick, watch } from 'vue';
import SlotGrid from './components/SlotGrid.vue';
import UiIcon from './components/UiIcon.vue';
import ChatMessage from './components/ChatMessage.vue';
import ChatLog from './components/ChatLog.vue';
import ChatFilters from './components/ChatFilters.vue';
import PlayerVitals from './components/PlayerVitals.vue';
import ChatDock from './components/ChatDock.vue';
import ChatSuggestions from './components/ChatSuggestions.vue';
import ChatBlocker from './components/ChatBlocker.vue';
import InventoryTop from './components/InventoryTop.vue';
import PlayerHud from './components/PlayerHud.vue';
import LiveView from './components/LiveView.vue';
import ServerConnectView from './components/ServerConnectView.vue';
import TooltipLines from './components/TooltipLines.vue';
import { isDonutSmp } from '../../shared/donutsmp.js';
import { formatIdentity } from './user-agent.js';
import BuyView from './components/BuyView.vue';
import { auctionEnchantments, auctionPage, auctionSearchText } from '../../shared/market.js';
import { expectValue } from '../../shared/bridge.js';
import MarketView from './components/MarketView.vue';
import OrdersView from './components/OrdersView.vue';
import SellView from './components/SellView.vue';
import AutoBuildView from './components/AutoBuildView.vue';
import SellTimingSettings from './components/SellTimingSettings.vue';
import GuestAccessPanel from './components/GuestAccessPanel.vue';
import RemoteAccessPanel from './components/RemoteAccessPanel.vue';
import SecurityAccessPanel from './components/SecurityAccessPanel.vue';
import { DEFAULT_P2P_WEB_URL, normalizeP2pRoomCode } from '../../shared/p2p.js';
import { marketPeriods, marketPeriodBounds } from '../../shared/market-period.js';
import { defaultSellTiming, restoreSellTiming } from '../../shared/sell-timing.js';
import { defaultSellRunLimit } from '../../shared/sell-run-limit.js';
import { defaultAuctionSlots, defaultSellForm, restoreSellConfig, sameAuctionItem } from '../../shared/auction.js';
import { createRequestId } from './request-id.js';
import { createRemote, createInputController } from './remote.js';
import { createContainerController } from './container.js';
import { delay } from '../../shared/async.js';

const appName = __APP_NAME__;
const baseUrl = import.meta.env.BASE_URL || '/';
const appTagline = __APP_TAGLINE__;
const appVersion = __APP_VERSION__;
document.title = appName;
const worldControls = useTemplateRef('world-controls');
const chatDock = useTemplateRef('chat-dock');
const chatPageInput = useTemplateRef('chat-page-input');
const buyConfirmDialogEl = useTemplateRef('buy-confirm-dialog');
const donutTabs = [{ id: 'buy', label: 'Buy Auction' }, { id: 'market', label: 'Market' }, { id: 'sell', label: 'Auto Sell' }, { id: 'orders', label: 'Orders' }];
const tabs = [{ id: 'live', label: 'Live', icon: 'live' }, { id: 'inventory', label: 'Inventory' }, { id: 'donutsmp', label: 'DonutSMP' }, { id: 'auto-build', label: 'Auto Build', icon: 'place' }, { id: 'chat', label: 'Chat' }, { id: 'settings', label: 'Settings' }];
const modes = [{ id: 'interact', label: 'Interact' }, { id: 'inspect', label: 'Inspect' }, { id: 'left', label: 'Left click' }, { id: 'right', label: 'Right click' }, { id: 'quick-move', label: 'Shift click' }];
const touchDevice = matchMedia('(pointer: coarse)').matches;
const mobileLaunch = touchDevice || innerWidth <= 760;
const pipStateKey = `${__APP_SLUG_NAME__}:pip-open`;
const pipDockKey = `${__APP_SLUG_NAME__}:pip-floating`;
const autoSwitchContainerKey = `${__APP_SLUG_NAME__}:auto-switch-container`;
const autoSwitchAuctionBuyKey = `${__APP_SLUG_NAME__}:auto-switch-auction-buy`;
const buyConfirmModeKey = `${__APP_SLUG_NAME__}:buy-confirm-mode`;
const showSettingsTabKey = `${__APP_SLUG_NAME__}:show-settings-tab`;
let savedPipState = !mobileLaunch;
let savedPipFloating = false;
let savedAutoSwitchContainer = true;
let savedAutoSwitchAuctionBuy = false;
let savedBuyConfirmMode = 'inventory';
let savedShowSettingsTab = false;
try {
	const saved = localStorage.getItem(pipStateKey);
	if (saved === 'true' || saved === 'false') savedPipState = saved === 'true';
} catch { }
try { savedPipFloating = localStorage.getItem(pipDockKey) === 'true'; } catch { }
try { if (localStorage.getItem(autoSwitchContainerKey) === 'false') savedAutoSwitchContainer = false; } catch { }
try { savedAutoSwitchAuctionBuy = localStorage.getItem(autoSwitchAuctionBuyKey) === 'true'; } catch { }
try { if (localStorage.getItem(buyConfirmModeKey) === 'dialog') savedBuyConfirmMode = 'dialog'; } catch { }
try { savedShowSettingsTab = localStorage.getItem(showSettingsTabKey) === 'true'; } catch { }
function extractInitialP2pRoom() {
	try {
		const hash = (window.location.hash || '').replace(/^#/, '');
		if (hash) {
			const queryPart = hash.startsWith('/') ? (hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '') : hash;
			if (queryPart) {
				const params = new URLSearchParams(queryPart);
				const fromHash = normalizeP2pRoomCode(params.get('p2p') || '');
				if (fromHash) return fromHash;
			}
		}
		const search = new URLSearchParams(window.location.search || '');
		return normalizeP2pRoomCode(search.get('p2p') || '');
	} catch { return ''; }
}
function extractInitialP2pPin() {
	try {
		const hash = (window.location.hash || '').replace(/^#/, '');
		const query = hash.startsWith('/') ? (hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '') : hash;
		const params = new URLSearchParams(query || window.location.search || '');
		return params.has('pk') ? params.get('pk') || 'invalid-pin' : '';
	} catch { return ''; }
}
function useHashRouting() {
	return ui.staticHost || baseUrl !== '/';
}
function buildRouteUrl(routePath, routeSearch = '') {
	const url = new URL(location.href);
	const cleanSearch = String(routeSearch || '').replace(/^\?/, '');
	if (useHashRouting()) {
		const params = new URLSearchParams(cleanSearch);
		params.delete('p2p');
		params.delete('pk');
		const room = normalizeP2pRoomCode(ui.p2pRoomInput || '');
		if (room) params.set('p2p', room);
		if (room && room === ui.trustedP2pRoom && ui.trustedP2pPin) params.set('pk', ui.trustedP2pPin);
		const qs = params.toString();
		url.hash = `#${routePath}${qs ? `?${qs}` : ''}`;
		return url;
	}
	url.pathname = routePath;
	url.search = cleanSearch ? `?${cleanSearch}` : '';
	return url;
}
function commitRouteUrl(url, { push = false } = {}) {
	if (useHashRouting()) {
		if (url.hash === location.hash) return;
	} else {
		if (url.pathname === location.pathname && url.search === location.search) return;
	}
	if (push) history.pushState(null, '', url);
	else history.replaceState(null, '', url);
}
function readRouteLocation() {
	if (!useHashRouting()) return { pathname: location.pathname, search: location.search };
	const raw = (location.hash || '').replace(/^#/, '');
	if (!raw.startsWith('/')) return { pathname: '/', search: '' };
	const qIndex = raw.indexOf('?');
	if (qIndex === -1) return { pathname: raw, search: '' };
	const pathname = raw.slice(0, qIndex) || '/';
	const params = new URLSearchParams(raw.slice(qIndex + 1));
	params.delete('p2p');
	params.delete('pk');
	const qs = params.toString();
	return { pathname, search: qs ? `?${qs}` : '' };
}
const initialP2pRoom = extractInitialP2pRoom();
const initialP2pPin = extractInitialP2pPin();
const buildDefaults = {
	autoBuildEnabled: false, autoBuildStrictLayers: false, autoBuildRemoveWrong: false, autoBuildRemoveExtra: false, autoBuildAutoTool: true, autoBuildSkipWater: true, autoBuildSkipLava: true, autoBuildAllowGive: false, autoBuildMissingMaterials: 'pause',
	autoBuildGroupingRadius: 5, autoBuildMaxWalkBetweenPlacements: 3,
	autoBuildCollectChests: false, autoBuildCollectOrders: false, autoBuildBuyAuction: false,
	autoBuildStashInventory: false, autoBuildFillContainers: false, autoBuildContainers: [], autoBuildAuctionRules: [],
	autoBuildIgnoreItems: [], autoBuildExcludeBuyItems: [], autoBuildExcludeOrderItems: []
};
const ui = reactive({ password: '', showPassword: false, guest: false, p2pMode: Boolean(initialP2pRoom), staticHost: false, p2pRoomInput: initialP2pRoom, p2pEditingRoom: !initialP2pRoom, guestAccess: { loaded: false, enabled: false, passwordRequired: true }, guests: [], showGuests: false, remote: null, connecting: false, loginError: '', state: {}, offline: false, connectionError: '', busy: false, desktopBusy: false, tab: 'inventory', settingsSection: 'general', settingsHistorySearch: '', pip: savedPipState, pipFloating: savedPipFloating, autoSwitchContainer: savedAutoSwitchContainer, autoSwitchAuctionBuy: savedAutoSwitchAuctionBuy, buyConfirmMode: savedBuyConfirmMode, showSettingsTab: savedShowSettingsTab, autoSellEnabled: false, buildSupply: {}, buildBusy: false, globalSettings: { ...buildDefaults, guestEnabled: false, guestPassword: '', guestStreamEnabled: true, networkScope: 'all', checkForUpdates: true, includePrerelease: false, p2pEnabled: false, p2pRoomCode: '', p2pWebUrl: DEFAULT_P2P_WEB_URL, ipProtection: { cooldownEnabled: true, cooldownMaxAttempts: 3, cooldownSeconds: 60, autoBlockEnabled: true, autoBlockAttempts: 5, autoBlockMinutes: 60 }, knownIps: [] }, p2p: { enabled: false, state: 'disabled', roomCode: '', webUrl: DEFAULT_P2P_WEB_URL, shareUrl: '', trackersConnected: 0, trackersTotal: 0, trackers: [], peers: 0, lastError: '' }, update: { currentVersion: appVersion, latestVersion: null, latestPrerelease: false, releaseUrl: 'https://github.com/victornpb/EnderWire/releases/latest', available: false, checking: false, checkedAt: null, error: null }, network: { host: '0.0.0.0', port: 3000, canChangeHost: false, canChangePassword: false }, savingHost: false, savingPassword: false, settingsSaving: false, yourIp: '', yourConnId: '', ipGuard: { blocked: [], cooldowns: [] }, access: { active: [], entries: [], hasMore: false, loadingOlder: false, olderLoaded: false, summary: { total: 0, owners: 0, guests: 0 } }, buyConfirmDialog: { open: false, listing: null }, donutTab: 'buy', lastView: 'inventory', controlChatOpen: false, landscapeImmersive: false, mode: 'interact', error: '', notice: '', message: '', chatInputFocused: false, chatOverlay: [], accessToasts: [], viewport: { width: innerWidth, height: innerHeight }, dock: { position: 'auto', bottom: 20, right: 25, collapsed: mobileLaunch, hudCollapsed: false, statusMode: 'compact' }, journal: { entries: [], error: '', hasMore: false, loadingOlder: false, olderLoaded: false }, chatFilters: { chat: true, event: true, text: '', mode: 'contains' }, selected: null, selectionGeneration: -1, selectionSession: '', confirmDrop: false, confirmStop: false, confirmResetPrefs: false, lastContainer: '', gesture: null, pointerX: 0, pointerY: 0, hoveredSlot: undefined });
ui.trustedP2pPin = initialP2pPin;
ui.trustedP2pRoom = initialP2pPin ? initialP2pRoom : '';
let chatTimer;
let stopConfirmTimer;
const dockKey = `${__APP_SLUG_NAME__}:dock`;
try {
	const saved = JSON.parse(localStorage.getItem(dockKey));
	if (saved && ['auto', 'bottom', 'right'].includes(saved.position) && Number.isFinite(saved.bottom) && saved.bottom >= 10 && saved.bottom <= 60 && Number.isFinite(saved.right) && saved.right >= 10 && saved.right <= 60 && typeof saved.collapsed === 'boolean' && typeof saved.hudCollapsed === 'boolean' && ['compact', 'normal', 'hidden'].includes(saved.statusMode)) Object.assign(ui.dock, saved);
} catch { }
const chatPosition = computed(() => ui.viewport.height >= ui.viewport.width || ui.dock.position === 'bottom' ? 'bottom' : 'right');
function standaloneDisplay() {
	return Boolean(window.navigator?.standalone || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches);
}
let viewportResetTimer;
function resizeViewport() {
	ui.viewport.width = innerWidth;
	ui.viewport.height = innerHeight;
	if (!touchDevice) return;
	const vv = window.visualViewport;
	const visualHeight = vv ? Math.round(vv.height) : innerHeight;
	const keyboardOpen = visualHeight > 0 && visualHeight < innerHeight - 80;
	document.documentElement.style.setProperty('--app-height', keyboardOpen ? `${visualHeight}px` : '');
}
function handleOrientationChange() {
	clearTimeout(viewportResetTimer);
	if (touchDevice && document.activeElement instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
		document.activeElement.blur();
	}
	const sync = () => {
		resizeViewport();
		if (landscapeControl.value && !standaloneDisplay()) {
			window.scrollTo(0, 1);
		} else if (window.scrollX !== 0 || window.scrollY !== 0) {
			window.scrollTo(0, 0);
		}
	};
	sync();
	viewportResetTimer = setTimeout(sync, 250);
}
function handleFocusOut() {
	if (!touchDevice) return;
	setTimeout(() => {
		const active = document.activeElement;
		if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return;
		resizeViewport();
		if (!landscapeControl.value && (window.scrollX !== 0 || window.scrollY !== 0)) window.scrollTo(0, 0);
	}, 80);
}
function toggleLandscapeFullscreen() {
	const entering = !ui.landscapeImmersive;
	ui.landscapeImmersive = entering;
	if (entering) {
		if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
			document.documentElement.requestFullscreen().catch(() => { });
		}
		if (!standaloneDisplay()) window.scrollTo(0, 1);
	} else if (document.fullscreenElement && document.exitFullscreen) {
		document.exitFullscreen().catch(() => { });
	}
}
const onDonutSmp = computed(() => !ui.offline && isDonutSmp(ui.state));
const serverDisconnected = computed(() => Boolean(ui.remote && !ui.offline && ui.state.connected === false));
const canWatchStream = computed(() => !ui.guest || ui.globalSettings.guestStreamEnabled);
const activeConnectionCount = computed(() => ui.guest ? (ui.access.summary?.total || 0) : (ui.access.active || []).length);
const activeGuestCount = computed(() => ui.guest ? (ui.access.summary?.guests || 0) : (ui.access.active || []).filter(item => item.role === 'guest').length);
const activeOwnerCount = computed(() => ui.guest ? (ui.access.summary?.owners || 0) : (ui.access.active || []).filter(item => item.role !== 'guest').length);
const connectionBreakdownText = computed(() => {
	const parts = [];
	if (activeOwnerCount.value) parts.push(`${activeOwnerCount.value} ${activeOwnerCount.value === 1 ? 'owner' : 'owners'}`);
	if (activeGuestCount.value) parts.push(`${activeGuestCount.value} ${activeGuestCount.value === 1 ? 'guest' : 'guests'}`);
	return parts.join(', ');
});
const connectionIndicatorLabel = computed(() => {
	const total = activeConnectionCount.value;
	return connectionBreakdownText.value ? `${total} connected (${connectionBreakdownText.value})` : `${total} connected`;
});
const connectionIndicatorTitle = computed(() => ui.guest ? connectionIndicatorLabel.value : `${connectionIndicatorLabel.value} — View active connections and history`);
const buildActive = computed(() => Boolean(ui.state.autoBuild?.active || ui.buildSupply.active));
const autoBuildAvailable = computed(() => !ui.guest && (ui.globalSettings.autoBuildEnabled || buildActive.value));
const remoteTabs = computed(() => tabs.filter(tab => (tab.id !== 'auto-build' || autoBuildAvailable.value) && (tab.id !== 'donutsmp' || onDonutSmp.value) && (tab.id !== 'live' || canWatchStream.value) && (tab.id !== 'settings' || ui.showSettingsTab)));
const isMobileLayout = computed(() => touchDevice || ui.viewport.width <= 760);
const autoSellAvailable = computed(() => ui.autoSellEnabled || Boolean(ui.sell?.running));
const visibleDonutTabs = computed(() => donutTabs.filter(tab => tab.id !== 'sell' || autoSellAvailable.value));
const landscapeControl = computed(() => ui.tab === 'live' && touchDevice && ui.viewport.width > ui.viewport.height);
watch(landscapeControl, active => {
	if (!active) ui.landscapeImmersive = false;
	const collapseBrowserChrome = Boolean(active && touchDevice && !standaloneDisplay());
	document.body.classList.toggle('landscape-scroll-collapse', collapseBrowserChrome);
	if (collapseBrowserChrome) requestAnimationFrame(() => window.scrollTo(0, 1));
	else if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
}, { immediate: true });
const compactControl = computed(() => ui.tab === 'live' && (ui.viewport.width <= 760 || touchDevice));
const hudStatusMode = computed(() => landscapeControl.value && ui.dock.statusMode === 'normal' ? 'compact' : ui.dock.statusMode);
const dockExpanded = computed(() => compactControl.value ? ui.controlChatOpen : !ui.dock.collapsed && ui.tab !== 'chat');
const pipActive = computed(() => ui.pip && canWatchStream.value && ui.state.protocolVersion >= 6 && ui.tab !== 'live');
const pipDocked = computed(() => pipActive.value && dockExpanded.value && !ui.pipFloating);
function togglePip() {
	setPip(!ui.pip);
}
function setPip(open) {
	ui.pip = open;
	try { localStorage.setItem(pipStateKey, String(open)); } catch { }
}
function setPipFloating(floating) {
	ui.pipFloating = floating;
	try { localStorage.setItem(pipDockKey, String(floating)); } catch { }
}
function setAutoSwitchContainer(enabled) {
	ui.autoSwitchContainer = Boolean(enabled);
	try { localStorage.setItem(autoSwitchContainerKey, String(ui.autoSwitchContainer)); } catch { }
}
function setAutoSwitchAuctionBuy(enabled) {
	ui.autoSwitchAuctionBuy = Boolean(enabled);
	try { localStorage.setItem(autoSwitchAuctionBuyKey, String(ui.autoSwitchAuctionBuy)); } catch { }
}
function setBuyConfirmMode(mode) {
	ui.buyConfirmMode = mode === 'dialog' ? 'dialog' : 'inventory';
	try { localStorage.setItem(buyConfirmModeKey, ui.buyConfirmMode); } catch { }
}
function setShowSettingsTab(enabled) {
	ui.showSettingsTab = Boolean(enabled);
	try { localStorage.setItem(showSettingsTabKey, String(ui.showSettingsTab)); } catch { }
}
function applySettings(value) {
	if (!value || typeof value !== 'object') return;
	if (Object.hasOwn(value, 'autoSellEnabled')) ui.autoSellEnabled = value.autoSellEnabled === true;
	for (const key of Object.keys(buildDefaults)) if (Object.hasOwn(value, key)) ui.globalSettings[key] = value[key];
	if (ui.tab === 'auto-build' && !autoBuildAvailable.value) changeTab('inventory', { automatic: true });
	if (Object.hasOwn(value, 'guestEnabled')) ui.globalSettings.guestEnabled = value.guestEnabled === true;
	if (Object.hasOwn(value, 'guestStreamEnabled')) ui.globalSettings.guestStreamEnabled = value.guestStreamEnabled !== false;
	if (Object.hasOwn(value, 'guestPassword')) ui.globalSettings.guestPassword = typeof value.guestPassword === 'string' ? value.guestPassword : '';
	if (value.networkScope === 'localhost' || value.networkScope === 'lan' || value.networkScope === 'all') ui.globalSettings.networkScope = value.networkScope;
	if (Object.hasOwn(value, 'checkForUpdates')) ui.globalSettings.checkForUpdates = value.checkForUpdates !== false;
	if (Object.hasOwn(value, 'includePrerelease')) ui.globalSettings.includePrerelease = value.includePrerelease === true;
	if (Object.hasOwn(value, 'p2pEnabled')) ui.globalSettings.p2pEnabled = value.p2pEnabled === true;
	if (Object.hasOwn(value, 'p2pRoomCode')) ui.globalSettings.p2pRoomCode = typeof value.p2pRoomCode === 'string' ? value.p2pRoomCode : '';
	if (Object.hasOwn(value, 'p2pWebUrl')) ui.globalSettings.p2pWebUrl = typeof value.p2pWebUrl === 'string' ? value.p2pWebUrl : DEFAULT_P2P_WEB_URL;
	if (Object.hasOwn(value, 'p2pIdentityEnabled')) ui.globalSettings.p2pIdentityEnabled = value.p2pIdentityEnabled === true;
	if (value.ipProtection && typeof value.ipProtection === 'object') Object.assign(ui.globalSettings.ipProtection, value.ipProtection);
	if (Array.isArray(value.knownIps)) ui.globalSettings.knownIps = value.knownIps.slice();
	if (!autoSellAvailable.value && ui.donutTab === 'sell') {
		if (ui.tab === 'donutsmp') openDonutTab('buy', true);
		else ui.donutTab = 'buy';
	}
	if (!canWatchStream.value && ui.tab === 'live') {
		changeTab('inventory', { automatic: true });
	}
}
function applyP2p(value) {
	if (!value || typeof value !== 'object') return;
	Object.assign(ui.p2p, value);
}
function applyUpdate(value) {
	if (!value || typeof value !== 'object') return;
	Object.assign(ui.update, value);
}
function formatUpdateTime(value) {
	if (!value) return 'Never';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return 'Never';
	return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
async function checkForUpdatesNow() {
	if (ui.guest || !ui.remote || ui.update.checking) return;
	ui.update.checking = true;
	ui.update.error = null;
	try {
		applyUpdate(await ui.remote.checkUpdates());
	} catch (error) {
		ui.update.error = error.message || 'Could not check for updates.';
	} finally {
		ui.update.checking = false;
	}
}
function applyIpGuard(value) {
	if (!value || typeof value !== 'object') return;
	ui.ipGuard.blocked = Array.isArray(value.blocked) ? value.blocked : [];
	ui.ipGuard.cooldowns = Array.isArray(value.cooldowns) ? value.cooldowns : [];
	if (typeof value.yourIp === 'string') ui.yourIp = value.yourIp;
}
let accessToastSeq = 0;
let prevAccessById = new Map();
let accessInitialized = false;
let accessToastHovered = false;
function setAccessToastHover(hovered) {
	accessToastHovered = hovered;
	if (!hovered) {
		const floor = Date.now() + 2000;
		ui.accessToasts = ui.accessToasts.map(toast => ({ ...toast, expires: Math.max(toast.expires, floor) }));
	}
}
function pushAccessToast(conn, action, tone, icon) {
	const now = Date.now();
	const role = conn?.role === 'guest' ? 'guest' : 'owner';
	const agent = formatIdentity(conn?.userAgent);
	const isP2p = Boolean(conn?.isP2p);
	ui.accessToasts = [...ui.accessToasts, { id: ++accessToastSeq, role, isP2p, action, agent, tone, icon, expires: now + 4500 }]
		.filter(item => accessToastHovered || item.expires > now)
		.slice(-3);
}
function applyAccess(value) {
	if (!value || typeof value !== 'object') return;
	if (value.summary && typeof value.summary === 'object') {
		ui.access.summary = {
			total: Number(value.summary.total) || 0,
			owners: Number(value.summary.owners) || 0,
			guests: Number(value.summary.guests) || 0
		};
	}
	if (ui.guest) return;
	if (typeof value.yourConnId === 'string') ui.yourConnId = value.yourConnId;
	const nextActive = Array.isArray(value.active) ? value.active : [];
	const nextMap = new Map(nextActive.map(conn => [conn.id, conn]));
	if (!accessInitialized) {
		accessInitialized = true;
	} else {
		for (const conn of nextActive) {
			if (conn.id === ui.yourConnId) continue;
			const prev = prevAccessById.get(conn.id);
			if (!prev) {
				pushAccessToast(conn, conn.watchingStream ? 'Connected & watching' : 'Connected', 'is-online', conn.watchingStream ? 'eye' : 'users');
			} else if (!prev.watchingStream && conn.watchingStream) {
				pushAccessToast(conn, 'Started watching', 'is-watch', 'eye');
			} else if (prev.watchingStream && !conn.watchingStream) {
				pushAccessToast(conn, 'Stopped watching', 'is-watch-off', 'eye-off');
			}
		}
		for (const [id, prev] of prevAccessById.entries()) {
			if (id !== ui.yourConnId && !nextMap.has(id)) {
				pushAccessToast(prev, 'Disconnected', 'is-offline', 'users');
			}
		}
	}
	prevAccessById = nextMap;
	ui.access.active = nextActive;
	const incoming = Array.isArray(value.entries) ? value.entries : [];
	if (!ui.access.olderLoaded || !ui.access.entries.length || !incoming.length) {
		ui.access.entries = incoming;
		ui.access.hasMore = Boolean(value.hasMore);
		return;
	}
	const firstIncomingId = incoming[0].id;
	const older = ui.access.entries.filter(entry => entry.id < firstIncomingId);
	ui.access.entries = [...older, ...incoming];
}
async function loadOlderAccess() {
	if (ui.access.loadingOlder || !ui.access.hasMore || !ui.remote || ui.guest) return;
	const oldestId = ui.access.entries[0]?.id;
	if (!oldestId) { ui.access.hasMore = false; return; }
	ui.access.loadingOlder = true;
	try {
		const page = await ui.remote.accessHistory({ beforeId: oldestId, limit: 100 });
		const incoming = Array.isArray(page?.entries) ? page.entries : [];
		if (incoming.length) {
			const seenIds = new Set(ui.access.entries.map(entry => entry.id));
			const uniqueOlder = incoming.filter(entry => !seenIds.has(entry.id));
			if (uniqueOlder.length) {
				ui.access.entries = [...uniqueOlder, ...ui.access.entries].sort((a, b) => a.id - b.id);
				ui.access.olderLoaded = true;
			}
		}
		ui.access.hasMore = Boolean(page?.hasMore);
	} catch (error) {
		ui.error = 'Could not load older connection history: ' + error.message;
	} finally {
		ui.access.loadingOlder = false;
	}
}
async function saveGlobalSettings(patch) {
	if (ui.guest || !ui.remote || !patch || typeof patch !== 'object') return;
	const previous = { autoSellEnabled: ui.autoSellEnabled, ...ui.globalSettings, ipProtection: { ...ui.globalSettings.ipProtection }, knownIps: [...ui.globalSettings.knownIps] };
	ui.settingsSaving = true;
	applySettings(patch);
	try {
		applySettings(await ui.remote.saveSettings(patch));
		if (Object.hasOwn(patch, 'guestPassword')) ui.notice = patch.guestPassword ? 'Guest password updated.' : 'Guest password cleared.';
		else if (Object.hasOwn(patch, 'ipProtection')) ui.notice = 'IP protection settings saved.';
		else if (Object.hasOwn(patch, 'p2pEnabled')) ui.notice = patch.p2pEnabled ? 'P2P remote access enabled.' : 'P2P remote access disabled.';
		else if (Object.hasOwn(patch, 'networkScope')) ui.notice = patch.networkScope === 'localhost' ? 'Direct HTTP access set to Local only.' : patch.networkScope === 'lan' ? 'Direct HTTP access set to Local + LAN.' : 'Direct HTTP access set to Local + LAN + External.';
		else if (Object.hasOwn(patch, 'p2pWebUrl')) ui.notice = 'P2P web app URL saved.';
	} catch (error) {
		applySettings(previous);
		ui.error = `Could not save global setting: ${error.message}`;
	} finally {
		ui.settingsSaving = false;
	}
}
async function rotateP2pRoom() {
	if (ui.guest || !ui.remote) return;
	ui.error = '';
	try {
		const result = await ui.remote.rotateP2pRoom();
		applyP2p(result);
		if (ui.remote.isP2p && result?.roomCode) {
			ui.p2pMode = true;
			ui.p2pRoomInput = result.roomCode;
			if (ui.trustedP2pPin) ui.trustedP2pRoom = result.roomCode;
			ui.p2pEditingRoom = false;
			const url = new URL(location.href);
			url.searchParams.delete('p2p');
			url.hash = `#/?p2p=${encodeURIComponent(result.roomCode)}${ui.trustedP2pPin ? `&pk=${encodeURIComponent(ui.trustedP2pPin)}` : ''}`;
			history.replaceState(null, '', url);
			await disconnect(true);
			return;
		}
		ui.notice = 'Generated a new P2P room code.';
	} catch (error) {
		ui.error = error.message;
	}
}
async function loadNetworkConfig() {
	if (ui.guest || !ui.remote) return;
	try {
		const cfg = await ui.remote.networkConfig();
		if (cfg && typeof cfg === 'object') Object.assign(ui.network, cfg);
	} catch { }
}
async function changeGatewayHost(nextHost) {
	if (ui.guest || !ui.remote || ui.savingHost) return;
	ui.savingHost = true;
	ui.error = '';
	try {
		const result = await ui.remote.saveNetworkConfig({ host: nextHost });
		if (result?.host) ui.network.host = result.host;
		ui.notice = nextHost === '127.0.0.1'
			? 'Switched gateway to Localhost only. Restarting gateway...'
			: 'Switched gateway to LAN access. Restarting gateway...';
	} catch (error) {
		ui.error = error.message;
	} finally {
		ui.savingHost = false;
	}
}
async function changeOwnerPassword(nextPassword) {
	if (ui.guest || !ui.remote || ui.savingPassword) return;
	ui.savingPassword = true;
	ui.error = '';
	try {
		await ui.remote.setOwnerPassword(nextPassword);
		ui.notice = 'Owner password updated. Signing out active sessions...';
	} catch (error) {
		ui.error = error.message;
	} finally {
		ui.savingPassword = false;
	}
}
async function lookupIp(ip) {
	if (!ui.remote) return { ip, error: 'Not connected' };
	return ui.remote.ipLookup(ip);
}
async function blockIp(ip, options = {}) {
	if (ui.guest || !ui.remote || !ip) return;
	ui.error = '';
	try {
		const result = await ui.remote.blockIp(ip, options);
		applyIpGuard(result);
		ui.notice = `Blocked IP ${result.entry?.ip || ip}.`;
	} catch (error) {
		ui.error = error.message;
	}
}
async function unblockIp(ip) {
	if (ui.guest || !ui.remote || !ip) return;
	ui.error = '';
	try {
		const result = await ui.remote.unblockIp(ip);
		applyIpGuard(result);
		ui.notice = `Unblocked IP ${ip}.`;
	} catch (error) {
		ui.error = error.message;
	}
}
const buildStartHint = computed(() => {
	if (buildActive.value) return '';
	if (!ui.state.capabilities?.actions?.includes('auto-build')) return 'Update the EnderWire mod to use Auto Build.';
	if (!ui.state.enabled) return 'Enable controls to start a build.';
	if (!ui.state.screen?.gameplay || ui.state.worldPaused) return 'Close the Minecraft menu, then start with one visible BuildPrint placement.';
	return '';
});

function saveBuildSetting(key, value) {
	return saveGlobalSettings({ [key]: value });
}

async function controlAutoBuild(operation, value) {
	if (!ui.remote || ui.buildBusy || ui.guest) return;
	ui.buildBusy = true;
	ui.error = '';
	try {
		const result = await ui.remote.action(ui.state, 'auto-build', { operation,
			...(Array.isArray(value) ? { keys: value } : Number.isSafeInteger(value) ? { materialsRequest: value } : {}) });
		if (result.state) applyState(result.state);
		ui.buildSupply = await ui.remote.autoBuildStatus();
	} catch (error) {
		ui.error = error.message;
	} finally {
		ui.buildBusy = false;
	}
}

watch(() => [ui.remote, ui.tab === 'auto-build', buildActive.value, ui.offline, ui.guest], ([remote, visible, active, offline, guest], _, onCleanup) => {
	if (!remote || (!visible && !active) || offline || guest) return;
	const controller = new AbortController();
	let timer;
	function poll() {
		remote.autoBuildStatus(controller.signal).then(state => {
			if (!controller.signal.aborted) ui.buildSupply = state;
		}).catch(() => {}).finally(() => {
			if (!controller.signal.aborted) timer = setTimeout(poll, 900);
		});
	}
	onCleanup(() => { clearTimeout(timer); controller.abort(); });
	poll();
}, { immediate: true });

async function setAutoSellEnabled(enabled) {
	await saveGlobalSettings({ autoSellEnabled: Boolean(enabled) });
}
function viewAuctionAsTable(always = false) {
	if (always) setAutoSwitchAuctionBuy(true);
	if (containerReturnTab) {
		changeTab('donutsmp', { donutTab: 'buy', automatic: true });
	} else {
		openDonutTab('buy');
	}
}
function resetAllPreferences() {
	const prefix = `${__APP_SLUG_NAME__}:`;
	const preserveDataKeys = new Set([`${prefix}sell-config`, `${prefix}auction-search-history`, `${prefix}chat-history`]);
	try {
		for (const key of Object.keys(localStorage)) {
			if (key.startsWith(prefix) && !preserveDataKeys.has(key)) localStorage.removeItem(key);
		}
	} catch { }
	const isMobile = touchDevice || innerWidth <= 760;
	ui.pip = !isMobile && canWatchStream.value;
	ui.pipFloating = false;
	ui.autoSwitchContainer = true;
	ui.autoSwitchAuctionBuy = false;
	ui.buyConfirmMode = 'inventory';
	ui.showSettingsTab = false;
	Object.assign(ui.dock, { position: 'auto', bottom: 20, right: 25, collapsed: isMobile, hudCollapsed: false, statusMode: 'compact' });
	Object.assign(ui.chatFilters, { chat: true, event: true, text: '', mode: 'contains' });
	Object.assign(ui.market.view, defaultMarketView());
	hasMarketDraft = false;
	worldControls.value?.resetPreferences?.();
	ui.confirmResetPrefs = false;
	ui.notice = 'All preferences reset to defaults.';
}
const dockStyle = computed(() => ({ '--chat-bottom': `${ui.dock.bottom}dvh`, '--chat-side': `${ui.dock.right}vw` }));
function saveDock() { try { localStorage.setItem(dockKey, JSON.stringify(ui.dock)); } catch { ui.error = 'Dock layout could not be saved in this browser.'; } }
function editDock(key, value) { ui.dock[key] = value; saveDock(); }
function toggleChat() {
	if (compactControl.value) {
		ui.controlChatOpen = !ui.controlChatOpen;
		document.getElementById('more-menu').hidePopover();
	} else if (ui.tab === 'chat') {
		changeTab(ui.lastView);
		editDock('collapsed', true);
	} else editDock('collapsed', !ui.dock.collapsed);
}
function cycleStatus() { const modes = ['compact', 'normal', 'hidden']; editDock('statusMode', modes[(modes.indexOf(ui.dock.statusMode) + 1) % modes.length]); }
const hudCycleTitle = computed(() => {
	if (ui.dock.hudCollapsed) return 'HUD hidden — click to show compact';
	if (ui.dock.statusMode === 'compact') return 'HUD: compact — click for full meters';
	if (ui.dock.statusMode === 'normal') return 'HUD: full meters — click for hotbar only';
	return 'HUD: hotbar only — click to hide all';
});
function cycleHud() {
	if (ui.dock.hudCollapsed) {
		ui.dock.hudCollapsed = false;
		ui.dock.statusMode = 'compact';
	} else if (ui.dock.statusMode === 'compact') {
		ui.dock.statusMode = 'normal';
	} else if (ui.dock.statusMode === 'normal') {
		ui.dock.statusMode = 'hidden';
	} else {
		ui.dock.hudCollapsed = true;
	}
	saveDock();
}
const chatFiltersKey = `${__APP_SLUG_NAME__}:chat-filters`;
try {
	const saved = JSON.parse(localStorage.getItem(chatFiltersKey));
	if (saved && typeof saved.chat === 'boolean' && typeof saved.event === 'boolean') {
		ui.chatFilters.chat = saved.chat;
		ui.chatFilters.event = saved.event;
		if (typeof saved.text === 'string') ui.chatFilters.text = saved.text;
		if (saved.mode === 'contains' || saved.mode === 'not-contains') ui.chatFilters.mode = saved.mode;
	}
} catch { }
const visibleChatOverlay = computed(() => {
	const query = String(ui.chatFilters.text || '').trim().toLowerCase();
	if (!query) return ui.chatOverlay;
	const exclude = ui.chatFilters.mode === 'not-contains';
	return ui.chatOverlay.filter(message => {
		const matched = String(message.text || '').toLowerCase().includes(query);
		return exclude ? !matched : matched;
	});
});
function setChatFilter(key, value) {
	ui.chatFilters[key] = value;
	if ((key === 'chat' || key === 'event') && value && ui.journal.entries.length > 0 && ui.journal.entries[0].id > 1) ui.journal.hasMore = true;
	try { localStorage.setItem(chatFiltersKey, JSON.stringify(ui.chatFilters)); } catch { ui.error = 'Chat display filters could not be saved in this browser.'; }
}
function applyJournal(value) {
	const incoming = Array.isArray(value?.entries) ? value.entries : [];
	ui.journal.error = value?.error || '';
	if (!ui.journal.olderLoaded || !ui.journal.entries.length || !incoming.length) {
		ui.journal.entries = incoming;
		ui.journal.hasMore = Boolean(value?.hasMore);
		return;
	}
	const firstIncomingId = incoming[0].id;
	const older = ui.journal.entries.filter(entry => entry.id < firstIncomingId);
	ui.journal.entries = [...older, ...incoming];
}
async function loadOlderJournal() {
	if (ui.journal.loadingOlder || !ui.journal.hasMore || !ui.remote) return;
	const oldestId = ui.journal.entries[0]?.id;
	if (!oldestId) { ui.journal.hasMore = false; return; }
	const streams = ['chat', 'event'].filter(stream => ui.chatFilters[stream]);
	if (!streams.length) return;
	ui.journal.loadingOlder = true;
	try {
		const page = await ui.remote.journalHistory({ beforeId: oldestId, limit: 100, streams });
		const incoming = Array.isArray(page?.entries) ? page.entries : [];
		if (incoming.length) {
			const seenIds = new Set(ui.journal.entries.map(entry => entry.id));
			const uniqueOlder = incoming.filter(entry => !seenIds.has(entry.id));
			if (uniqueOlder.length) {
				ui.journal.entries = [...uniqueOlder, ...ui.journal.entries].sort((a, b) => a.id - b.id);
				ui.journal.olderLoaded = true;
			}
		}
		ui.journal.hasMore = Boolean(page?.hasMore);
	} catch (error) {
		ui.journal.error = 'Could not load older messages: ' + error.message;
	} finally {
		ui.journal.loadingOlder = false;
	}
}

const seenMessages = new Set();
let chatSession;
ui.sell = { timing: { ...defaultSellTiming }, countdown: null, countdownUntil: 0, id: null, version: -1, starting: false, running: false, refreshingAuction: false, refreshingContainers: false, containerError: '', containers: [], phase: 'idle', listed: 0, remaining: 0, slot: 0, error: '' };
ui.sellConfig = { directives: [], settings: { ...defaultAuctionSlots, runLimit: { ...defaultSellRunLimit } }, settingsOpen: false };
ui.orders = { selected: null, run: { id: null, version: -1, phase: 'idle', running: false, collected: 0, collectionReason: '', countdown: null, countdownUntil: 0 } };
ui.buyRoute = { query: '', search: '', version: 0 };
let buyUrlState = { query: '', search: '' };
function buyUrlForState() {
	const routePath = buyUrlState.query ? `/donutsmp/buy/${encodeURIComponent(buyUrlState.query)}` : '/donutsmp/buy';
	return buildRouteUrl(routePath, buyUrlState.search);
}
function syncBuyUrl({ query = '', search = '', push = false } = {}) {
	buyUrlState = { query: String(query || '').trim(), search: String(search || '') };
	if (ui.tab !== 'donutsmp' || ui.donutTab !== 'buy' || !ui.remote) return;
	commitRouteUrl(buyUrlForState(), { push });
}
function defaultMarketView() {
	return { catalogSearch: '', librarySort: 'active', libraryPriceBasis: 'item', libraryCategory: 'all', watchlist: [], hideFilledShulkers: true, hideEnchanted: false, libraryPageSize: 50, compareSize: 64, distributionScope: 'all', distributionQuantity: 1, distributionBuyQuantity: 64, distributionSellQuantity: 1, distributionRange: 'typical', distributionAxis: 'units', distributionScale: 'auto', distributionGrouping: 'exact', distributionPlot: 'scatter', distributionPriceBasis: 'item', distributionPriceFrom: 0, distributionPriceTo: 100, distributionTrimPercentile: 0, heatmapQuantity: null, period: 'all', from: '', to: '', fee: 2, grouped: true, onlyDeals: false, pageSize: 50, variant: null };
}
ui.market = { form: { query: '', pages: 3, stackSize: null, details: '', auctionSort: 'lowest-price' }, run: { id: null, version: -1, phase: 'idle', running: false, page: 0, observed: 0, results: [], countdown: null, form: {} }, history: [], distributions: [], historyMode: false, historyLoading: false, historyTruncated: false, lastItem: null, catalog: { items: [], total: 0 }, catalogLoading: false, watchlistRun: { running: false, index: 0, total: 0, current: '' }, view: defaultMarketView(), sortBy: 'unit-price', direction: 'asc' };
const marketDraftKey = __APP_SLUG_NAME__ + ':market-draft';
let hasMarketDraft = false;
try { const saved = JSON.parse(localStorage.getItem(marketDraftKey)); if (saved?.form) { Object.assign(ui.market, { form: saved.form, sortBy: saved.sortBy, direction: saved.direction }); if (saved.view) Object.assign(ui.market.view, saved.view); hasMarketDraft = true; } } catch { }
function editMarket(field, value) {
	if (field === 'form' && JSON.stringify(value) !== JSON.stringify(ui.market.form)) ui.market.distributions = [];
	if (field === 'form' && value.query !== ui.market.form.query) ui.market.view.variant = null;
	ui.market[field] = value;
	try { localStorage.setItem(marketDraftKey, JSON.stringify({ form: ui.market.form, sortBy: ui.market.sortBy, direction: ui.market.direction, view: ui.market.view })); hasMarketDraft = true; } catch { ui.error = 'Browser storage is unavailable. Market fields cannot be saved.'; }
}
function editMarketView(key, value) {
	if (key === 'compareSize' && (!Number.isInteger(value) || value < 1 || value > 99)) return;
	if (key === 'fee' && (!Number.isFinite(value) || value < 0 || value > 100)) return;
	if (['distributionPriceFrom', 'distributionPriceTo'].includes(key) && (!Number.isInteger(value) || value < 0 || value > 100)) return;
	if (key === 'distributionTrimPercentile' && (!Number.isInteger(value) || value < 0 || value > 49)) return;
	if (key === 'distributionPriceBasis' && !['item', 'stack'].includes(value)) return;
	if (key === 'libraryPriceBasis' && !['item', 'stack'].includes(value)) return;
	if (key === 'heatmapQuantity' && value !== null && value !== 'all' && (!Number.isInteger(value) || value < 1 || value > 99)) return;
	ui.market.view[key] = value; editMarket('view', { ...ui.market.view });
	if (['period', 'from', 'to'].includes(key)) { ui.market.distributions = []; if (ui.market.historyMode) void loadMarketHistory(); else void loadMarketCatalog(); }
	if (key === 'variant' && ui.market.historyMode) void loadMarketHistory();
	if (['period', 'from', 'to', 'libraryPriceBasis', 'distributionPriceBasis', 'catalogSearch', 'libraryCategory', 'librarySort', 'heatmapQuantity', 'distributionPlot', 'distributionScope', 'distributionScale', 'variant'].includes(key)) {
		syncMarketUrl();
	}
}
function variantNeedsParam(variant) {
	if (!variant) return false;
	try {
		const [itemId, name, details] = JSON.parse(variant);
		if (Array.isArray(details) && details.length > 0) return true;
		const slug = String(itemId || '').replace(/^minecraft:/, '').toLowerCase();
		const normName = String(name || '').trim().toLowerCase().replaceAll(' ', '_');
		return Boolean(slug && normName && slug !== normName);
	} catch { return true; }
}
function marketUrlForState() {
	const view = ui.market.view;
	const params = new URLSearchParams();
	let routePath = '/donutsmp/market';
	if (ui.market.historyMode && ui.market.form.query) {
		const slug = ui.market.form.query.replace(/^minecraft:/, '');
		routePath = `/donutsmp/market/${encodeURIComponent(slug)}`;
		if (variantNeedsParam(view.variant)) params.set('variant', view.variant);
		if (view.period && view.period !== 'all') params.set('period', view.period);
		if (view.period === 'custom') {
			if (view.from) params.set('from', view.from);
			if (view.to) params.set('to', view.to);
		}
		if (view.distributionPriceBasis === 'stack') params.set('basis', 'stack');
		if (view.heatmapQuantity !== null && view.heatmapQuantity !== undefined) params.set('qty', String(view.heatmapQuantity));
		if (view.distributionPlot === 'candles') params.set('plot', 'candles');
		if (view.distributionScope === 'latest') params.set('scope', 'latest');
		if (view.distributionScale && view.distributionScale !== 'auto') params.set('scale', view.distributionScale);
	} else {
		if (view.catalogSearch.trim()) params.set('q', view.catalogSearch.trim());
		if (view.libraryCategory && view.libraryCategory !== 'all') params.set('cat', view.libraryCategory);
		const normalizedSort = view.librarySort === 'increase' ? 'rise' : view.librarySort === 'discount' ? 'drop' : view.librarySort === 'observations' ? 'active' : view.librarySort;
		if (normalizedSort && normalizedSort !== 'active') params.set('sort', normalizedSort);
		if (view.period && view.period !== 'all') params.set('period', view.period);
		if (view.period === 'custom') {
			if (view.from) params.set('from', view.from);
			if (view.to) params.set('to', view.to);
		}
		if (view.libraryPriceBasis === 'stack') params.set('basis', 'stack');
	}
	return buildRouteUrl(routePath, params.toString());
}
function syncMarketUrl({ push = false } = {}) {
	if (ui.tab !== 'donutsmp' || ui.donutTab !== 'market' || !ui.remote) return;
	commitRouteUrl(marketUrlForState(), { push });
}
function applyMarketRoute(route) {
	const params = route.params || new URLSearchParams();
	const periodParam = params.get('period');
	const period = periodParam && marketPeriods.some(p => p.id === periodParam) ? periodParam : 'all';
	const basis = params.get('basis') === 'stack' ? 'stack' : 'item';
	const cat = ['all', 'tools', 'armor', 'blocks', 'other'].includes(params.get('cat')) ? params.get('cat') : 'all';
	const sort = ['active', 'recent', 'drop', 'rise', 'name'].includes(params.get('sort')) ? params.get('sort') : 'active';
	const plot = params.get('plot') === 'candles' ? 'candles' : 'scatter';
	const scope = params.get('scope') === 'latest' ? 'latest' : 'all';
	const scale = ['auto', 'linear', 'log'].includes(params.get('scale')) ? params.get('scale') : 'auto';
	const rawQty = params.get('qty');
	let heatmapQuantity = null;
	if (rawQty === 'all') heatmapQuantity = 'all';
	else if (rawQty && /^\d+$/.test(rawQty)) {
		const n = Number(rawQty);
		if (n >= 1 && n <= 99) heatmapQuantity = n;
	}
	const nextView = {
		...ui.market.view,
		period,
		from: period === 'custom' ? (params.get('from') || '') : '',
		to: period === 'custom' ? (params.get('to') || '') : '',
		libraryPriceBasis: basis,
		distributionPriceBasis: basis,
		heatmapQuantity,
		distributionPlot: plot,
		distributionScope: scope,
		distributionScale: scale,
	};
	if (!route.marketItem) {
		nextView.catalogSearch = params.get('q') || '';
		nextView.libraryCategory = cat;
		nextView.librarySort = sort;
		nextView.variant = null;
		ui.market.historyMode = false;
		editMarket('view', nextView);
		void loadMarketCatalog();
		return;
	}
	const itemId = route.marketItem.includes(':') ? route.marketItem : `minecraft:${route.marketItem}`;
	const variant = params.get('variant') || null;
	nextView.variant = variant;
	ui.market.form = { ...ui.market.form, query: itemId, details: '', stackSize: null };
	ui.market.lastItem = { itemId, name: itemId.replace(/^minecraft:/, '').replaceAll('_', ' '), variant };
	ui.market.historyMode = true;
	editMarket('view', nextView);
	void loadMarketHistory({ autoBasis: !params.has('basis') });
}
let catalogRequest = 0; let historyRequest = 0; let watchlistGeneration = 0; let marketJobWaiter;
async function loadMarketCatalog() {
	if (!ui.remote || !onDonutSmp.value) return;
	const request = ++catalogRequest; ui.market.catalogLoading = true; ui.error = '';
	try {
		const bounds = marketPeriodBounds(ui.market.view.period, Date.now(), ui.market.view.from, ui.market.view.to);
		const result = await ui.remote.marketCatalog({ search: ui.market.view.catalogSearch, query: ui.market.form.query, ...bounds });
		if (request === catalogRequest) ui.market.catalog = result;
	} catch (error) { if (request === catalogRequest) { ui.error = error.message; ui.market.catalog = { items: [], references: [], total: 0 }; } }
	finally { if (request === catalogRequest) ui.market.catalogLoading = false; }
}
async function browseMarketItem(item) {
	ui.market.lastItem = { itemId: item.itemId, name: item.name, variant: item.variant };
	editMarket('form', { ...ui.market.form, query: item.itemId, details: '', stackSize: null });
	ui.market.view.variant = item.variant;
	ui.market.view.heatmapQuantity = null;
	editMarket('view', { ...ui.market.view });
	ui.market.historyMode = true;
	syncMarketUrl({ push: true });
	await loadMarketHistory({ autoBasis: true });
}
function closeMarketItem() {
	ui.market.historyMode = false;
	ui.market.view.variant = null;
	ui.market.view.heatmapQuantity = null;
	editMarket('view', { ...ui.market.view });
	syncMarketUrl({ push: true });
	void loadMarketCatalog();
}
function openMarketItemInBuy({ name, itemId, quantity, details = [] }) {
	const query = String(name || itemId || '').trim();
	if (!query) return;
	const params = new URLSearchParams();
	params.set('sort', quantity ? 'price-asc' : 'unitPrice-asc');
	if (itemId) {
		const slug = itemId.replace(/^minecraft:/, '');
		params.set('type', slug);
		if (name && name.trim().toLowerCase() !== slug.replaceAll('_', ' ').toLowerCase()) {
			params.set('typeName', name.trim());
		}
	}
	if (Number.isInteger(quantity) && quantity >= 1 && quantity <= 99) params.set('qty', String(quantity));
	for (const ench of auctionEnchantments(details)) params.append('ench', ench);
	buyUrlState = { query, search: params.toString() };
	changeTab('donutsmp', { donutTab: 'buy' });
	if (canAct.value) void searchAuction(query);
}
function openBuyItemInMarket({ itemId = '', name = '', variant = null, quantity = null, search = '' } = {}) {
	if (itemId) {
		const cleanName = name || itemId.replace(/^minecraft:/, '').replaceAll('_', ' ');
		ui.market.lastItem = { itemId, name: cleanName, variant };
		editMarket('form', { ...ui.market.form, query: itemId, details: '', stackSize: null });
		ui.market.view.variant = variant || null;
		ui.market.view.heatmapQuantity = Number.isInteger(quantity) && quantity >= 1 && quantity <= 99 ? quantity : null;
		editMarket('view', { ...ui.market.view });
		ui.market.historyMode = true;
		changeTab('donutsmp', { donutTab: 'market' });
		void loadMarketHistory({ autoBasis: true });
		return;
	}
	ui.market.historyMode = false;
	ui.market.view.variant = null;
	ui.market.view.heatmapQuantity = null;
	ui.market.view.catalogSearch = String(search || '').trim();
	editMarket('view', { ...ui.market.view });
	changeTab('donutsmp', { donutTab: 'market' });
	void loadMarketCatalog();
}
function waitForMarketJob(id) {
	if (ui.market.run.id === id && !ui.market.run.running) return Promise.resolve({ ...ui.market.run });
	return new Promise(resolve => { marketJobWaiter = { id, resolve }; });
}
function applyMarket(job) {
	if (job.id === ui.market.run.id && job.version < ui.market.run.version) return;
	const wasRunning = ui.market.run.running;
	const capturedAt = ui.market.run.capture?.lastAt;
	Object.assign(ui.market.run, job, { countdownUntil: job.countdown ? performance.now() + job.countdown.remainingMs : 0 });
	if (job.id && (!hasMarketDraft || job.running)) editMarket('form', { ...job.form });
	if (job.capture?.lastAt && job.capture.lastAt !== capturedAt && ui.remote && ui.tab === 'donutsmp' && ui.donutTab === 'market') { if (ui.market.historyMode) void loadMarketHistory(); else void loadMarketCatalog(); }
	if (wasRunning && !job.running && ui.remote) void loadMarketCatalog();
	if (job.running && !wasRunning) { ui.market.historyMode = false; openDonutTab('market', true); }
	if (!job.running && marketJobWaiter?.id === job.id) { marketJobWaiter.resolve({ ...job }); marketJobWaiter = undefined; }
}
async function searchMarket() {
	if (!canAct.value) return;
	ui.busy = true; ui.error = ''; ui.market.historyMode = false;
	try { applyMarket(await ui.remote.startMarket(JSON.parse(JSON.stringify(ui.market.form)), JSON.parse(JSON.stringify(ui.sell.timing)))); }
	catch (error) { ui.error = error.message; } finally { ui.busy = false; }
}
async function refreshMarketWatchlist(entries) {
	if (!canAct.value || ui.market.watchlistRun.running || !Array.isArray(entries) || !entries.length) return;
	const items = [...new Map(entries.filter(entry => typeof entry.itemId === 'string').map(entry => [entry.itemId, entry])).values()];
	const baseForm = JSON.parse(JSON.stringify(ui.market.form)); const timing = JSON.parse(JSON.stringify(ui.sell.timing)); const generation = ++watchlistGeneration;
	ui.market.watchlistRun = { running: true, index: 0, total: items.length, current: '' }; ui.error = ''; openDonutTab('market');
	try {
		for (let index = 0; index < items.length; index++) {
			if (generation !== watchlistGeneration) break;
			const item = items[index]; const form = { ...baseForm, query: item.itemId, stackSize: null, details: '' };
			ui.market.watchlistRun = { running: true, index: index + 1, total: items.length, current: item.name };
			editMarket('form', form);
			const started = await ui.remote.startMarket(form, timing); applyMarket(started);
			if (generation !== watchlistGeneration) break;
			const completed = await waitForMarketJob(started.id);
			if (generation !== watchlistGeneration || completed.phase !== 'complete') break;
		}
	} catch (error) { ui.error = error.message; }
	finally {
		ui.market.watchlistRun = { running: false, index: 0, total: 0, current: '' };
		editMarket('form', baseForm); void loadMarketCatalog();
	}
}
function preferredMarketBasis(distributions, variant) {
	if (!Array.isArray(distributions) || !distributions.length) return null;
	const profile = (variant && distributions.find(entry => entry.variant === variant)) || distributions[0];
	const sizes = profile?.all?.sizes;
	if (!Array.isArray(sizes) || !sizes.length) return null;
	let total = 0;
	let single = 0;
	let stack = 0;
	for (const size of sizes) {
		const count = Number(size?.observations) || 0;
		total += count;
		if (size.quantity === 1) single += count;
		else if (size.quantity === 64) stack += count;
	}
	if (!total) return null;
	if (stack > total / 2) return 'stack';
	if (single > total / 2) return 'item';
	return null;
}
async function loadMarketHistory({ autoBasis = false } = {}) {
	if (!onDonutSmp.value) return;
	void loadMarketCatalog();
	const request = ++historyRequest; ui.market.historyLoading = true; ui.error = '';
	try {
		const result = await ui.remote.marketHistory({ query: ui.market.form.query, stackSize: ui.market.form.stackSize, details: ui.market.form.details, ...marketPeriodBounds(ui.market.view.period, Date.now(), ui.market.view.from, ui.market.view.to), limit: 1000, scanId: null, variant: ui.market.view.variant });
		if (request !== historyRequest) return;
		ui.market.distributions = result.distributions; ui.market.history = result.observations; ui.market.historyTruncated = result.truncated; ui.market.historyMode = true;
		if (autoBasis) {
			const preferred = preferredMarketBasis(result.distributions, ui.market.view.variant);
			if (preferred && ui.market.view.distributionPriceBasis !== preferred) {
				editMarket('view', { ...ui.market.view, distributionPriceBasis: preferred });
				syncMarketUrl();
			}
		}
	} catch (error) { ui.error = error.message; } finally { if (request === historyRequest) ui.market.historyLoading = false; }
}
const legacySellDraftKey = __APP_SLUG_NAME__ + ':sell-draft';
let legacySellDraft;
try {
	const saved = JSON.parse(localStorage.getItem(legacySellDraftKey));
	if (saved?.timing) {
		const directives = saved.directives || (saved.target ? [{ id: createRequestId(), selection: saved.target, form: { ...defaultSellForm, ...saved.form }, slots: 1, enabled: true }] : []);
		if (directives.length) legacySellDraft = { directives, settings: restoreSellConfig(directives, saved.settings).settings, timing: restoreSellTiming(saved.timing) };
	}
} catch { }
function editSell(field, value) {
	if (ui.guest) return;
	if ((ui.sell.running || ui.sell.starting || ui.sell.refreshingAuction) && field !== 'settingsOpen') return;
	if (field === 'settingsOpen') { ui.sellConfig.settingsOpen = value; return; }
	const target = field === 'timing' ? ui.sell : ui.sellConfig;
	target[field] = JSON.parse(JSON.stringify(value));
	if (ui.remote) void ui.remote.configureSell({ directives: ui.sellConfig.directives.map(({ icon, ...item }) => item), settings: ui.sellConfig.settings, timing: ui.sell.timing }).then(applySell).catch(error => { ui.error = error.message; });
}
async function updateDisabledDirective({ id, replacement }) {
	if (ui.guest || !ui.remote) return;
	try {
		const directive = replacement ? { ...replacement, icon: undefined } : null;
		applySell(await ui.remote.configureSell({ disabledDirective: { jobId: ui.sell.id, id, replacement: directive } }));
	} catch (error) { ui.error = error.message; }
}
let desktop;
let escapeInput;
let containerReturnTab;
let containerReturnDonutTab;
let pendingAuctionBuy = null;
let lastPress = { slot: -1, button: -1, time: 0 };
const boardView = computed(() => ui.tab === 'inventory' && !serverDisconnected.value);
const inventoryOpen = computed(() => Boolean(ui.state.screen?.interactive && ui.state.screen.inventory));
const containerOpen = computed(() => Boolean(ui.state.screen?.interactive && !ui.state.screen.inventory));
const containerTitle = computed(() => String(ui.state.screen?.title || '').replace(/\u00a7[0-9a-fk-or]/gi, '').trim() || 'Container');
const hasSidebar = computed(() => Boolean(ui.selected && boardView.value));
const updated = computed(() => ui.state.protocolVersion >= 2);
const isRunning = computed(() => (buildActive.value && !ui.state.autoBuild?.paused && !ui.buildSupply.paused) || ui.sell.running || ui.sell.refreshingAuction || ui.orders.run.running || ui.market.run.running || ui.market.watchlistRun.running);
const activeTask = computed(() => {
	if (buildActive.value) return 'Auto Build';
	if (ui.sell.running) return 'Auto Sell';
	if (ui.sell.refreshingAuction) return 'the auction refresh';
	if (ui.orders.run.running) return 'Order collection';
	if (ui.market.watchlistRun.running || ui.market.run.running) return 'the Market scan';
	return '';
});
const canTypeChat = computed(() => Boolean(!ui.guest && ui.state.connected && ui.state.enabled && !ui.offline && !isRunning.value));
const canAct = computed(() => Boolean(canTypeChat.value && !ui.busy && !ui.desktopBusy));
const chatBlocker = computed(() => {
	if (ui.guest || ui.offline || !ui.state.connected) return null;
	if (!ui.state.enabled) return { kind: 'disabled', tone: 'positive', message: 'Controls disabled', action: 'Enable controls' };
	if (isRunning.value) return { kind: 'running', tone: 'danger', message: `${activeTask.value || 'Automation'} is running`, action: 'Stop' };
	if (ui.state.paused) return { kind: 'paused', tone: 'positive', message: 'Game is paused', action: 'Resume game' };
	if (ui.state.screen && ui.state.screen.gameplay === false) {
		if (ui.state.screen.inventory) return { kind: 'inventory', tone: 'accent', message: 'Inventory is open', action: 'Close inventory' };
		const title = containerTitle.value;
		return { kind: 'screen', tone: 'accent', message: title && title !== 'Container' ? `${title} is open` : 'A screen is open', action: 'Close screen' };
	}
	return null;
});
const canRefreshSellAuction = computed(() => typeof ui.sell.refreshingAuction === 'boolean'
	&& (canAct.value || Boolean(ui.sell.running && !ui.guest && ui.state.enabled && !ui.offline && ui.sell.session === ui.state.session)));
const canSkipSellCooldown = computed(() => Boolean(ui.sell.running && ui.sell.countdown?.kind === 'purchase' && !ui.guest && ui.state.enabled && !ui.offline && ui.sell.session === ui.state.session));
const canLaunchSell = computed(() => Boolean(!ui.guest && ui.state.connected && !ui.offline && !ui.busy && !ui.desktopBusy && !isRunning.value));
const interactionBlock = computed(() => {
	if (ui.offline || !ui.state.connected) return 'disconnected';
	if (isRunning.value) return 'running';
	if (!ui.state.enabled) return 'disabled';
	if (ui.mode === 'interact' && ui.state.protocolVersion < 5) return 'outdated';
	if (!ui.state.screen?.interactive) return 'closed';
	if (ui.busy) return 'busy';
	return '';
});
const canNative = computed(() => !interactionBlock.value && ui.state.protocolVersion >= 5);
const draggedSlots = computed(() => ui.gesture ? ui.gesture.path.map(point => point.slot) : []);
const canHoldInput = computed(() => Boolean(!ui.guest && ui.state.connected && ui.state.enabled && !ui.offline && !isRunning.value));
const moneyBalance = computed(() => {
	for (const line of ui.state.scoreboard?.lines || []) {
		const text = line.text.replace(/\u00a7./g, '').trim();
		const match = /^(?:Money:\s*)?(\$\s*\d[\d,.]*[kmbt]?)$/i.exec(text);
		if (match) return match[1];
	}
	return '';
});
const icons = computed(() => ui.state.icons || {});
const activeHotbarItem = computed(() => hotbar.value.find(item => item.index === ui.state.player?.selectedSlot));
const hotbar = computed(() => (ui.state.inventory || []).filter(item => item.index < 9));
const backpack = computed(() => (ui.state.inventory || []).filter(item => item.index >= 9 && item.index < 36));
const offhand = computed(() => ui.state.inventoryTop?.find(item => item.role === 'offhand'));
const containerSlots = computed(() => (ui.state.screen?.slots || []).filter(item => !item.playerInventory));
const playerSlots = computed(() => (ui.state.screen?.slots || []).filter(item => item.playerInventory));
const selectedSlot = computed(() => ui.selected?.slot);
const selectionStale = computed(() => {
	if (!ui.selected) return false;
	if (ui.selectionSession !== ui.state.session || ui.selectionGeneration !== ui.state.screen?.generation) return true;
	const current = ui.state.screen?.slots.find(item => item.slot === selectedSlot.value);
	return !current || current.fingerprint !== ui.selected.fingerprint;
});
const canClick = computed(() => canAct.value && ui.state.screen?.interactive && selectedSlot.value !== undefined && !selectionStale.value);
function openDonutTab(donutTab, automatic = false) {
	if (onDonutSmp.value) changeTab('donutsmp', { donutTab, automatic });
}
function openLiveFromPip() {
	changeTab('live');
}
function readTabRoute() {
	const current = readRouteLocation();
	const path = current.pathname.replace(/\/$/, '');
	const segments = path.slice(1).split('/').filter(Boolean);
	const [tab, donutTab = 'buy', subSlug] = segments;
	if (tab === 'donutsmp') {
		if (segments.length <= 2 && donutTabs.some(view => view.id === donutTab)) {
			return { tab, donutTab, marketItem: null, buyQuery: '', params: new URLSearchParams(current.search) };
		}
		if (segments.length === 3 && donutTab === 'market' && subSlug) {
			let marketItem = '';
			try { marketItem = decodeURIComponent(subSlug); } catch { return null; }
			if (marketItem) return { tab, donutTab: 'market', marketItem, buyQuery: '', params: new URLSearchParams(current.search) };
		}
		if (segments.length === 3 && donutTab === 'buy' && subSlug) {
			let buyQuery = '';
			try { buyQuery = decodeURIComponent(subSlug); } catch { return null; }
			if (buyQuery) return { tab, donutTab: 'buy', marketItem: null, buyQuery, params: new URLSearchParams(current.search) };
		}
		return null;
	}
	if (tab === 'settings' || tab === 'control-panel') {
		if (segments.length === 1) return { tab: 'settings', settingsSection: 'general' };
		if (segments.length === 2 && settingsSections.has(segments[1])) return { tab: 'settings', settingsSection: segments[1] };
		return null;
	}
	if (segments.length === 1 && tab === 'control') return { tab: 'live' };
	if (segments.length === 1 && tabs.some(view => view.id === tab)) return { tab };
	return null;
}
function restoreTab() {
	if (!ui.remote) return;
	const route = readTabRoute();
	if (route?.tab === 'live' && !canWatchStream.value) {
		changeTab('inventory', { automatic: true });
		return;
	}
	if (route?.tab === 'donutsmp' && !onDonutSmp.value) {
		changeTab('inventory', { automatic: true });
		return;
	}
	if (route?.tab === 'donutsmp' && route?.donutTab === 'sell' && !autoSellAvailable.value) {
		changeTab('donutsmp', { donutTab: 'buy', automatic: true });
		return;
	}
	if (route?.tab === 'settings' && (route.settingsSection === 'remote' || route.settingsSection === 'connections' || route.settingsSection === 'security') && ui.guest) {
		changeTab('settings', { settingsSection: 'general', automatic: true });
		return;
	}
	changeTab(route?.tab ?? 'inventory', { donutTab: route?.donutTab, settingsSection: route?.settingsSection, fromHistory: true });
	if (route?.tab === 'donutsmp' && route?.donutTab === 'market') applyMarketRoute(route);
	if (route?.tab === 'donutsmp' && route?.donutTab === 'buy') {
		const search = route.params ? route.params.toString() : '';
		buyUrlState = { query: route.buyQuery || '', search };
		ui.buyRoute = { query: route.buyQuery || '', search, version: ui.buyRoute.version + 1 };
	}
}
function changeTab(tab, { donutTab = ui.donutTab, settingsSection = ui.settingsSection, automatic = false, fromHistory = false } = {}) {
	// The first game snapshot and job updates must leave explicit URLs available for restoration after login.
	if (automatic && !ui.remote && readTabRoute()) return;
	if (tab === 'live' && !canWatchStream.value) tab = 'inventory';
	if (tab === 'auto-build' && !autoBuildAvailable.value) tab = 'inventory';
	if (tab === 'donutsmp' && !onDonutSmp.value) tab = 'inventory';
	if (tab === 'donutsmp' && donutTab === 'sell' && !autoSellAvailable.value) donutTab = 'buy';
	if (tab === 'settings') {
		if (!settingsSections.has(settingsSection)) settingsSection = 'general';
		if ((settingsSection === 'remote' || settingsSection === 'connections' || settingsSection === 'security') && ui.guest) settingsSection = 'general';
	}
	if (tab === 'chat' && ui.tab !== 'chat') ui.lastView = ui.tab;
	if (tab === 'live' && ui.tab !== 'live') {
		ui.controlChatOpen = false;
	}
	if (!automatic) {
		containerReturnTab = undefined;
		containerReturnDonutTab = undefined;
		pendingAuctionBuy = null;
		ui.buyConfirmDialog.open = false;
	}
	ui.gesture = null;
	ui.tab = tab;
	ui.donutTab = donutTab;
	ui.settingsSection = settingsSection;
	ui.selected = null;
	ui.confirmDrop = false;
	ui.confirmResetPrefs = false;
	cancelStopConfirm();
	if (fromHistory) return;
	if (tab === 'donutsmp' && donutTab === 'buy' && (buyUrlState.query || buyUrlState.search)) {
		ui.buyRoute = { ...buyUrlState, version: ui.buyRoute.version + 1 };
	}
	const url = tab === 'donutsmp' && donutTab === 'market'
		? marketUrlForState()
		: tab === 'donutsmp' && donutTab === 'buy'
			? buyUrlForState()
			: buildRouteUrl(
				tab === 'donutsmp'
					? `/donutsmp/${donutTab}`
					: tab === 'settings'
						? (settingsSection === 'general' ? '/settings' : `/settings/${settingsSection}`)
						: `/${tab}`
			);
	if (!useHashRouting() && location.pathname === '/' && !location.search && tab === 'inventory') return;
	commitRouteUrl(url, { push: !automatic });
}
function setMode(mode) { ui.gesture = null; ui.mode = mode; }
function applyState(state) {
	if (ui.state.session === state.session && state.sequence !== undefined && ui.state.sequence !== undefined && state.sequence < ui.state.sequence) return;
	if (ui.state.session !== state.session) { containerReturnTab = undefined; containerReturnDonutTab = undefined; pendingAuctionBuy = null; ui.buyConfirmDialog.open = false; }
	if (chatSession !== state.session) {
		chatSession = state.session;
		seenMessages.clear();
		for (const message of state.chat || []) seenMessages.add(message.id);
		ui.chatOverlay = [];
	} else {
		const now = Date.now();
		const incoming = (state.chat || []).filter(message => !seenMessages.has(message.id));
		for (const message of incoming) seenMessages.add(message.id);
		if (incoming.length) {
			ui.chatOverlay = [...ui.chatOverlay, ...incoming.map(message => ({ ...message, stream: 'chat', expires: now + 5000 }))].filter(message => message.expires > now).slice(-3);
		}
		// Keep deduplication bounded to the server's retained chat history.
		const active = new Set((state.chat || []).map(message => message.id));
		for (const id of seenMessages) if (!active.has(id)) seenMessages.delete(id);
	}
	if (ui.mode === 'interact' && state.protocolVersion < 5) setMode('inspect');
	const wasOnDonutSmp = onDonutSmp.value;
	const menuClosed = ui.state.screen?.interactive && !state.screen?.interactive;
	ui.state = state;
	if (wasOnDonutSmp && !onDonutSmp.value) leaveDonutSmp();
	if (!wasOnDonutSmp && onDonutSmp.value) showRunningDonutJob();
	const container = `${state.session}:${state.screen?.generation}`;
	const isAuctionScreen = onDonutSmp.value && auctionPage(state.screen) !== null;
	if (container !== ui.lastContainer) { ui.gesture = null; desktop?.cancel(); }
	if (state.screen?.interactive && container !== ui.lastContainer && !isRunning.value) {
		if (ui.tab === 'live') {
			if (isAuctionScreen && ui.autoSwitchAuctionBuy) {
				containerReturnTab = 'live';
				containerReturnDonutTab = ui.donutTab;
				changeTab('donutsmp', { donutTab: 'buy', automatic: true });
			} else if (ui.autoSwitchContainer) {
				containerReturnTab = 'live';
				containerReturnDonutTab = ui.donutTab;
				changeTab('inventory', { automatic: true });
			}
		} else if (ui.tab === 'inventory' && isAuctionScreen && ui.autoSwitchAuctionBuy) {
			if (!containerReturnTab) {
				containerReturnTab = 'inventory';
				containerReturnDonutTab = ui.donutTab;
			}
			changeTab('donutsmp', { donutTab: 'buy', automatic: true });
		} else if (ui.tab === 'donutsmp' && ui.donutTab === 'buy' && pendingAuctionBuy && auctionPage(state.screen) === null) {
			const pending = pendingAuctionBuy;
			pendingAuctionBuy = null;
			if (ui.buyConfirmMode === 'dialog') {
				ui.buyConfirmDialog = { open: true, listing: pending.listing };
			} else {
				if (!containerReturnTab) {
					containerReturnTab = 'donutsmp';
					containerReturnDonutTab = 'buy';
				}
				changeTab('inventory', { automatic: true });
			}
		}
	} else if (container !== ui.lastContainer && isAuctionScreen) {
		pendingAuctionBuy = null;
		ui.buyConfirmDialog.open = false;
	}
	if (menuClosed) {
		pendingAuctionBuy = null;
		ui.buyConfirmDialog.open = false;
		ui.selected = null;
		ui.confirmDrop = false;
		const onAutoSwitchedView = boardView.value || (ui.tab === 'donutsmp' && ui.donutTab === 'buy');
		if (onAutoSwitchedView && containerReturnTab) changeTab(containerReturnTab, { donutTab: containerReturnDonutTab, automatic: true });
		containerReturnTab = undefined;
		containerReturnDonutTab = undefined;
	}
	ui.lastContainer = container;
}
function applySell(sell) {
	if (sell.id === ui.sell.id && sell.version < ui.sell.version && sell.version !== 0) return;
	const wasRunning = ui.sell.running;
	const directivesChanged = sell.directiveRevision !== ui.sell.directiveRevision;
	const hasServerConfig = Array.isArray(sell.directives) && sell.directives.length > 0 && sell.settings;
	// A running gateway can outlive a frontend reload. Its managed job still owns the slot snapshot.
	const auction = sell.auction && !Object.hasOwn(sell.auction, 'session')
		? { ...sell.auction, session: sell.session, total: sell.settings.total }
		: sell.auction;
	Object.assign(ui.sell, sell, { auction });
	if (sell.directives && ((hasServerConfig && !sell.running) || sell.running || wasRunning)
		&& ((hasServerConfig && !sell.running) || !wasRunning || !sell.running || directivesChanged || sell.directives.some((item, index) => item.enabled !== ui.sellConfig.directives[index]?.enabled))) syncSellConfig(sell);
	ui.sell.countdownUntil = sell.countdown ? performance.now() + sell.countdown.remainingMs : 0;
	if (sell.running && !wasRunning) openDonutTab('sell', true);
}

function syncSellConfig(sell) {
	const directives = sell.directives.map(item => {
		if (item.icon) return item;
		const draft = ui.sellConfig.directives.find(draft => draft.id === item.id && sameAuctionItem(draft.selection, item.selection));
		return draft?.icon ? { ...item, icon: draft.icon } : item;
	});
	const config = restoreSellConfig(directives, sell.settings);
	if (!config.settings.runLimit) config.settings.runLimit = { ...defaultSellRunLimit };
	Object.assign(ui.sellConfig, config);
}

function applyOrders(job) {
	if (job.id === ui.orders.run.id && job.version < ui.orders.run.version) return;
	const wasRunning = ui.orders.run.running;
	Object.assign(ui.orders.run, job);
	ui.orders.run.countdownUntil = job.countdown ? performance.now() + job.countdown.remainingMs : 0;
	if (job.running && !wasRunning) openDonutTab('orders', true);
}
function loadAuctionMarketStats(variants, signal) {
	return ui.remote.marketCatalog({ variants }, signal);
}

function requestAuctionHistory(operation) {
	return ui.remote.auctionHistory(operation);
}

async function loadAuctionMarketIcon(name, itemId, signal) {
	const query = itemId || name;
	const { references } = await ui.remote.marketCatalog({ query, search: query, from: 0, to: Date.now() }, signal);
	const namedMatch = references.find(item => item.iconUrl && item.name.toLowerCase() === name.toLowerCase());
	return namedMatch?.iconUrl || references.find(item => item.iconUrl)?.iconUrl || '';
}

const canRefreshSellMarket = computed(() => Boolean(ui.remote && canAct.value && onDonutSmp.value && !isRunning.value && !ui.state.screen?.carried?.count));

async function loadSellAnalytics(params, signal) {
	if (!ui.remote) return null;
	return ui.remote.sellAnalytics(params, signal);
}

function quoteQuantile(sorted, q) {
	if (!sorted.length) return 0;
	const pos = (sorted.length - 1) * q;
	const base = Math.floor(pos);
	const rest = pos - base;
	return sorted[base + 1] !== undefined ? sorted[base] + rest * (sorted[base + 1] - sorted[base]) : sorted[base];
}

async function loadSellMarketQuote(selection, signal) {
	if (!ui.remote || !selection) return null;
	const query = String(selection.name || selection.itemId || '').replace(/^minecraft:/, '').replaceAll('_', ' ').trim();
	if (!query) return null;
	const { references = [] } = await ui.remote.marketCatalog({ query, search: '', from: 0, to: Date.now() }, signal);
	if (!references.length) return null;
	const exact = references.filter(item => item.itemId === selection.itemId && item.name === selection.name);
	const pool = exact.length ? exact : references;
	const tooltipLines = new Set((selection.tooltip || []).slice(1).map(line => line.trim()).filter(Boolean));
	const match = pool.find(item => item.details?.length === tooltipLines.size && item.details.every(line => tooltipLines.has(line.trim())))
		|| pool.slice().sort((a, b) => (a.details?.length || 0) - (b.details?.length || 0) || (b.latestAt || 0) - (a.latestAt || 0))[0];
	const singleLow = match?.current?.bulkMedian ?? match?.current?.median ?? null;
	const singleHigh = match?.current?.median ?? singleLow;
	if (!Number.isFinite(singleLow) || singleLow <= 0) return null;

	const maxStack = selection.maxStackSize || 64;
	let stackLow = maxStack > 1 ? (match.current?.bulkStackMedian ?? null) : null;
	let stackHigh = null;
	if (maxStack > 1 && match?.itemId) {
		try {
			const history = await ui.remote.marketHistory({ itemId: match.itemId, details: '', stackSize: maxStack, from: 0, to: Date.now(), limit: 200 }, signal);
			const rows = (history?.observations ?? []).filter(row => row.quantity === maxStack && (!match.variant || row.variant === match.variant));
			if (rows.length) {
				const byScan = new Map();
				for (const row of rows) {
					const key = row.scanId || 'scan';
					if (!byScan.has(key)) byScan.set(key, { at: row.observedAt, prices: [] });
					const bucket = byScan.get(key);
					bucket.at = Math.max(bucket.at, row.observedAt);
					bucket.prices.push(row.price);
				}
				const orderedScans = [...byScan.values()].sort((a, b) => a.at - b.at);
				const latestPrices = [...orderedScans.at(-1).prices].sort((a, b) => a - b);
				const lowerHalf = latestPrices.slice(0, Math.max(1, Math.ceil(latestPrices.length / 2)));
				stackLow = quoteQuantile(lowerHalf, 0.5);
				stackHigh = quoteQuantile(latestPrices, 0.5);
			}
		} catch { }
	}
	return {
		itemId: match.itemId,
		name: match.name,
		variant: match.variant ?? null,
		unitPrice: singleLow,
		singleLow,
		singleHigh: Number.isFinite(singleHigh) ? Math.max(singleLow, singleHigh) : singleLow,
		stackLow: Number.isFinite(stackLow) && stackLow > 0 ? stackLow : null,
		stackHigh: Number.isFinite(stackHigh) && stackHigh > 0 ? Math.max(stackLow || 0, stackHigh) : null,
		floor: match.current?.min ?? null,
		latestAt: match.latestAt ?? match.current?.at ?? null,
		observations: match.observations ?? 0
	};
}

async function refreshSellMarketQuote(selection) {
	if (!canRefreshSellMarket.value || !selection) return loadSellMarketQuote(selection);
	const query = String(selection.name || selection.itemId || '').replace(/^minecraft:/, '').replaceAll('_', ' ').trim();
	if (!query) return null;
	const prevGen = ui.state.screen?.generation ?? -1;
	const sent = await searchAuction(query);
	if (!sent) return loadSellMarketQuote(selection);
	const isReady = screen => auctionPage(screen) !== null && screen.generation !== prevGen;
	if (!isReady(ui.state.screen)) {
		await new Promise(resolve => {
			let done = false;
			let stopWatch;
			const finish = () => { if (done) return; done = true; clearTimeout(timer); stopWatch?.(); resolve(); };
			const timer = setTimeout(finish, 4500);
			stopWatch = watch(() => ui.state.screen, screen => {
				if (isReady(screen)) finish();
			});
		});
	}
	if (auctionPage(ui.state.screen) !== null) {
		await new Promise(resolve => setTimeout(resolve, 450));
		if (ui.state.screen?.interactive && !ui.state.screen?.carried?.count) {
			await act('close-screen', { expect: [expectValue(['screen', 'generation'], ui.state.screen.generation)] });
		}
		await new Promise(resolve => setTimeout(resolve, 100));
	}
	return loadSellMarketQuote(selection);
}

async function searchAuction(query) {
	let text;
	try { text = 'ah ' + auctionSearchText(query); }
	catch (error) { ui.error = error.message; return false; }
	if (!canAct.value || !onDonutSmp.value) return false;
	const { screen, session, controlEpoch } = ui.state;
	if (screen.carried.count) { ui.error = 'Place the carried stack before searching the auction.'; return false; }
	if (screen.interactive) {
		const closed = await act('close-screen', { expect: [expectValue(['screen', 'generation'], screen.generation), expectValue(['screen', 'carried', 'count'], 0)] });
		if (!closed) return false;
	} else if (ui.state.paused && !await act('resume-game')) return false;
	if (onDonutSmp.value && ui.state.session === session && ui.state.controlEpoch === controlEpoch) return act('command', { text });
	return false;
}
async function clickAuctionSlot(selection) {
	if (!canAct.value || !onDonutSmp.value) return;
	const { screen, session, controlEpoch } = ui.state;
	const { generation, title, stateId, slot, fingerprint } = selection;
	if (selection.session !== session || selection.controlEpoch !== controlEpoch || auctionPage(screen) === null ||
		screen.generation !== generation || screen.title !== title || screen.stateId !== stateId ||
		screen.carried.count || screen.slots[slot]?.fingerprint !== fingerprint) {
		ui.error = 'The auction page changed. Review the current listing and try again.';
		return;
	}
	const expect = [
		expectValue(['screen', 'generation'], generation),
		expectValue(['screen', 'title'], title),
		expectValue(['screen', 'stateId'], stateId),
		expectValue(['screen', 'carried', 'count'], 0),
		expectValue(['screen', 'slots', slot, 'fingerprint'], fingerprint)
	];
	if (selection.buy) pendingAuctionBuy = { listing: selection.listing || null };
	const ok = await act('container-input', { expect, clicks: [{ slot, input: 'PICKUP', button: 0 }] });
	if (!ok && selection.buy) pendingAuctionBuy = null;
}
const buyConfirmDialogVisible = computed(() => ui.buyConfirmDialog.open && ui.tab === 'donutsmp' && ui.donutTab === 'buy' && containerOpen.value && auctionPage(ui.state.screen) === null);
const buyConfirmSlot = computed(() =>
	containerSlots.value.find(item => item.count > 0 && /\bconfirm\b/i.test(item.name || ''))
	|| containerSlots.value.find(item => item.count > 0 && /^(minecraft:)?(lime|green)_stained_glass/.test(item.itemId || '') && item.name?.trim() && !/\bcancel\b/i.test(item.name))
	|| null
);
const buyConfirmCancelSlot = computed(() =>
	containerSlots.value.find(item => item.count > 0 && /\bcancel\b/i.test(item.name || ''))
	|| containerSlots.value.find(item => item.count > 0 && /^(minecraft:)?red_stained_glass/.test(item.itemId || '') && item.name?.trim() && !/\bconfirm\b/i.test(item.name))
	|| null
);
watch(buyConfirmDialogVisible, async visible => {
	await nextTick();
	const dialog = buyConfirmDialogEl.value;
	if (!dialog) return;
	if (visible && !dialog.open) dialog.showModal();
	else if (!visible && dialog.open) dialog.close();
});
async function clickBuyConfirmSlot(slot) {
	if (!canAct.value || !slot || !slot.count) return;
	const { screen } = ui.state;
	if (!screen?.interactive) return;
	const expect = [
		expectValue(['screen', 'generation'], screen.generation),
		expectValue(['screen', 'stateId'], screen.stateId),
		expectValue(['screen', 'carried', 'count'], 0),
		expectValue(['screen', 'slots', slot.slot, 'fingerprint'], slot.fingerprint)
	];
	await act('container-input', { expect, clicks: [{ slot: slot.slot, input: 'PICKUP', button: 0 }] });
}
async function cancelBuyConfirm() {
	if (buyConfirmCancelSlot.value && canAct.value) {
		await clickBuyConfirmSlot(buyConfirmCancelSlot.value);
		return;
	}
	if (canHoldInput.value && ui.state.screen?.interactive) {
		await closeMenu();
		return;
	}
	ui.buyConfirmDialog.open = false;
}
function openBuyConfirmInInventory() {
	ui.buyConfirmDialog.open = false;
	if (!containerReturnTab) {
		containerReturnTab = 'donutsmp';
		containerReturnDonutTab = 'buy';
	}
	changeTab('inventory', { automatic: true });
}
async function clickOrder(item) {
	const current = ui.state.screen?.slots.find(slot => slot.slot === item.slot && slot.itemId === item.itemId && slot.name === item.name);
	if (!current) { ui.error = 'The order menu changed. Select the item again.'; return; }
	await act('container-input', { expect: [{ path: ['screen', 'generation'], value: ui.state.screen.generation }, { path: ['screen', 'slots', current.slot, 'itemId'], value: current.itemId }, { path: ['screen', 'slots', current.slot, 'name'], value: current.name }, { path: ['screen', 'carried', 'count'], value: 0 }], clicks: [{ slot: current.slot, input: 'PICKUP', button: 0 }] });
}
async function collectOrder(item) {
	if (!canAct.value) return;
	ui.busy = true; ui.error = '';
	try { applyOrders(await ui.remote.collectOrders({ itemId: item.itemId, name: item.name, tooltip: item.tooltip }, JSON.parse(JSON.stringify(ui.sell.timing)))); }
	catch (error) { ui.error = error.message; }
	finally { ui.busy = false; }
}
async function resumeOrderCollection() {
	if (ui.busy || isRunning.value || ui.offline) return;
	ui.busy = true; ui.error = '';
	try { applyOrders(await ui.remote.resumeOrders(ui.orders.run.id, JSON.parse(JSON.stringify(ui.sell.timing)))); }
	catch (error) { ui.error = error.message; }
	finally { ui.busy = false; }
}
function showRunningDonutJob() {
	if (ui.sell.running) openDonutTab('sell', true);
	else if (ui.orders.run.running) openDonutTab('orders', true);
	else if (ui.market.run.running) openDonutTab('market', true);
}
function leaveDonutSmp() {
	if (ui.tab === 'donutsmp') changeTab('inventory', { automatic: true });
	ui.orders.selected = null;
	watchlistGeneration++;
	if (marketJobWaiter) { marketJobWaiter.resolve({ ...ui.market.run, running: false, phase: 'error' }); marketJobWaiter = undefined; }
}
function applyGuestAccess(value) {
	if (!value || typeof value !== 'object' || typeof value.guestEnabled !== 'boolean' || typeof value.guestPasswordRequired !== 'boolean') return false;
	ui.guestAccess.loaded = true;
	ui.guestAccess.enabled = value.guestEnabled;
	ui.guestAccess.passwordRequired = value.guestPasswordRequired;
	return true;
}
async function loadGuestAccess() {
	try {
		const response = await fetch('/api/session');
		const session = await response.json();
		if (!response.ok || !applyGuestAccess(session)) throw new Error(session.error || 'Could not check guest access');
		return session;
	} catch (error) {
		ui.loginError = error.message;
		return null;
	}
}
function setP2pMode(enabled) {
	ui.p2pMode = Boolean(enabled);
	if (ui.p2pMode && !ui.p2pRoomInput) ui.p2pEditingRoom = true;
	ui.loginError = '';
}
async function setLoginRole(guest) {
	ui.loginError = '';
	if (!guest) {
		ui.guest = false;
		return;
	}
	if (ui.p2pMode) {
		ui.guest = true;
		return;
	}
	const access = ui.guestAccess.loaded ? ui.guestAccess : await loadGuestAccess();
	if (!access) return;
	if (!access.enabled && access.guestEnabled !== true) {
		ui.guest = false;
		ui.loginError = 'Guest access is disabled.';
		return;
	}
	ui.guest = true;
	if (!access.passwordRequired && access.guestPasswordRequired !== true) {
		ui.password = '';
		ui.showPassword = false;
	}
}
const loginDetails = reactive({ open: false, steps: [] });

async function connect(restore = false) {
	if (ui.connecting && !restore) return;
	const started = performance.now();
	let recording = true;
	loginDetails.steps = [];
	function onLoginStep(message) {
		if (!recording) return;
		const elapsed = ((performance.now() - started) / 1000).toFixed(1);
		loginDetails.steps.push({ elapsed, message });
		if (loginDetails.steps.length > 80) loginDetails.steps.shift();
	}
	ui.connecting = true;
	ui.loginError = '';
	try {
		let remote;
		if (ui.p2pMode) {
			onLoginStep('Checking the P2P room code.');
			const code = normalizeP2pRoomCode(ui.p2pRoomInput);
			if (!code) throw new Error('Enter a valid P2P room code (e.g. ew-xxxx-xxxx-xxxx).');
			ui.p2pRoomInput = code;
			if (ui.guest) { ui.tab = 'inventory'; ui.mode = 'inspect'; }
			remote = createRemote({ password: ui.password, p2p: { roomCode: code, identityPublicKey: code === ui.trustedP2pRoom ? ui.trustedP2pPin : '', role: ui.guest ? 'guest' : 'owner' } });
		} else {
			if (!restore) {
				onLoginStep('Requesting a session from the local gateway.');
				const response = await fetch('/api/session', { method: 'POST', headers: { 'X-Password': ui.password, 'X-Role': ui.guest ? 'guest' : 'owner' } });
				onLoginStep('Gateway session response: HTTP ' + response.status + '.');
				if (!response.ok) throw new Error((await response.json()).error);
			}
			if (restore) {
				onLoginStep('Restoring the saved gateway session.');
				const session = await (await fetch('/api/session')).json();
				applyGuestAccess(session);
				ui.guest = session.role === 'guest';
			}
			if (ui.guest) { ui.tab = 'inventory'; ui.mode = 'inspect'; }
			remote = createRemote({});
		}
		await remote.connect({ onLoginStep, onState(state) { if (!ui.desktopBusy) applyState(state); }, onIpGuard: applyIpGuard, onAccess: applyAccess, onSettings: applySettings, onJournal: applyJournal, onSell: applySell, onOrders: applyOrders, onMarket: applyMarket, onP2p: applyP2p, onUpdate: applyUpdate, onStatus(online, error) { const reconnecting = ui.offline; ui.offline = !online; ui.connectionError = online ? '' : error; if (online && reconnecting && onDonutSmp.value) showRunningDonutJob(); if (!online) { leaveDonutSmp(); desktop?.cancel(); ui.gesture = null; } } });
		ui.remote = markRaw(remote);
		if (!ui.guest) void loadNetworkConfig();
		if (legacySellDraft && !ui.sell.directives?.length && ui.sell.version === 0) {
			try {
				applySell(await remote.configureSell(legacySellDraft));
				localStorage.removeItem(legacySellDraftKey);
				legacySellDraft = undefined;
			} catch (error) { ui.error = 'Auto Sell configuration recovery failed: ' + error.message; }
		}
		escapeInput?.close();
		escapeInput = createInputController({ remote, getState: () => ui.state, onError: error => { ui.error = error.message; } });
		desktop = createContainerController({ remote, getState: () => ui.state, setState: applyState, onBusy: busy => { ui.desktopBusy = busy; }, onError: message => { ui.error = message; ui.gesture = null; } });
		ui.password = '';
		ui.showPassword = false;
		ui.offline = false;
		restoreTab();
	} catch (error) {
		onLoginStep('Sign-in failed. See the error above.');
		loginDetails.open = true;
		ui.loginError = error.message;
	} finally {
		recording = false;
		ui.connecting = false;
	}
}
const settingsNavItems = computed(() => {
	const items = [
		{ id: 'general', label: 'General', subtitle: 'Containers & browser', icon: 'sliders' },
		{ id: 'automation', label: 'Automation', subtitle: 'Auto Sell & delays', icon: 'hourglass' }
	];
	if (!ui.guest) {
		const activeCount = (ui.access.active || []).length;
		const blockedCount = (ui.ipGuard.blocked || []).length;
		items.push(
			{ id: 'remote', label: 'Remote P2P', subtitle: 'Internet access', icon: 'globe', badge: ui.globalSettings.p2pEnabled ? 'On' : '', badgeClass: 'is-online' },
			{ id: 'connections', label: 'Connections', subtitle: 'Active & history', icon: 'users', badge: activeCount ? String(activeCount) : '', badgeClass: 'is-online' },
			{ id: 'security', label: 'Security', subtitle: 'Access, passwords & IPs', icon: 'lock', badge: blockedCount ? String(blockedCount) : '', badgeClass: 'is-error' }
		);
	}
	return items;
});
const settingsSections = new Set(['general', 'automation', 'remote', 'connections', 'security']);
const activeSettingsSection = computed(() => settingsNavItems.value.some(item => item.id === ui.settingsSection) ? ui.settingsSection : 'general');
function openSettings(section = 'general') {
	changeTab('settings', { settingsSection: section });
}
function openSettingsFromMenu(section = 'general') {
	closePopover('more-menu');
	closePopover('app-menu');
	openSettings(section);
}
function filterHistoryIp(ip) {
	ui.settingsHistorySearch = ip || '';
	openSettings('connections');
	void nextTick(() => {
		document.getElementById('cp-connection-history')?.scrollIntoView({ block: 'nearest' });
	});
}
function closePopover(id) {
	const el = document.getElementById(id);
	if (el?.matches?.(':popover-open')) el.hidePopover();
}
function openConnections() {
	closePopover('more-menu');
	closePopover('app-menu');
	openSettings('connections');
}
function openConnectionToast() {
	ui.accessToasts = [];
	accessToastHovered = false;
	openConnections();
	void nextTick(() => {
		document.getElementById('cp-connection-history')?.scrollIntoView({ block: 'nearest' });
	});
}
async function openGuests() {
	closePopover('more-menu');
	closePopover('app-menu');
	openSettings('security');
	void nextTick(() => {
		document.getElementById('cp-guest-access')?.scrollIntoView({ block: 'nearest' });
	});
}
async function disconnectGuest(id) {
	try {
		if (ui.remote) await ui.remote.disconnectGuest(id);
		else { const response = await fetch('/api/guests?id=' + encodeURIComponent(id), { method: 'DELETE' }); if (!response.ok) throw new Error('Could not disconnect guest'); }
	} catch (error) { ui.error = error.message; }
}
async function disconnectAllGuests() {
	try {
		if (ui.remote) await ui.remote.disconnectAllGuests();
		else { const response = await fetch('/api/guests?all=1', { method: 'DELETE' }); if (!response.ok) throw new Error('Could not disconnect guests'); }
	} catch (error) { ui.error = error.message; }
}
async function enable() {
	ui.busy = true;
	ui.error = '';
	try { await ui.remote.enable(await ui.remote.state()); applyState(await ui.remote.state()); }
	catch (error) { ui.error = error.message; }
	finally { ui.busy = false; }
}
async function joinServer(address) {
	if (ui.guest || ui.busy || !ui.remote) return;
	ui.busy = true;
	ui.error = '';
	try {
		await ui.remote.connectServer(address);
		ui.notice = 'Connection request sent.';
	} catch (error) {
		ui.error = `Could not join server: ${error.message}`;
	} finally {
		ui.busy = false;
	}
}
function cancelStopConfirm() {
	ui.confirmStop = false;
	clearTimeout(stopConfirmTimer);
	stopConfirmTimer = undefined;
}
function requestStop(event) {
	if (event?.currentTarget instanceof HTMLElement && event.currentTarget.offsetWidth <= 44) {
		ui.confirmStop = true;
		clearTimeout(stopConfirmTimer);
		stopConfirmTimer = setTimeout(cancelStopConfirm, 5000);
		return;
	}
	void stop();
}
function confirmStopNow() {
	cancelStopConfirm();
	void stop();
}
async function stop() {
	cancelStopConfirm();
	if (ui.market.watchlistRun.running) { watchlistGeneration++; if (marketJobWaiter) { marketJobWaiter.resolve({ ...ui.market.run, running: false, phase: 'stopped' }); marketJobWaiter = undefined; } }
	desktop?.cancel(); ui.gesture = null;
	ui.state = { ...ui.state, enabled: false };
	ui.notice = '';
	try { await ui.remote.stop(); }
	catch (error) { ui.error = `Stop could not reach the client: ${error.message}`; }
	if (ui.remote) {
		for (let attempt = 0; attempt < 40; attempt++) {
			try {
				const sell = await ui.remote.sellStatus();
				applySell(sell);
				if (!sell.running && !sell.refreshingAuction) break;
			} catch { break; }
			await delay(50);
		}
	}
}
async function disconnectGame() {
	if (ui.guest || !ui.remote || ui.offline || !ui.state.connected || ui.busy) return;
	ui.busy = true;
	ui.error = '';
	ui.notice = '';
	try {
		await stop();
		await ui.remote.disconnect();
		ui.state = { ...ui.state, connected: false, enabled: false };
		ui.notice = 'Disconnected from the game server.';
	} catch (error) { ui.error = `Disconnect could not reach the client: ${error.message}`; }
	finally { ui.busy = false; }
}
async function startSelling() {
	const restartJobId = !ui.state.enabled && ui.state.session === ui.sell.session && ['stopped', 'error'].includes(ui.sell.phase) ? ui.sell.id : undefined;
	if (!canLaunchSell.value || (!ui.state.enabled && !restartJobId)) return;
	ui.busy = true; ui.sell.starting = true; ui.error = '';
	try {
		// Item images are captured by the gateway so start requests stay within the socket payload limit.
		const directives = ui.sellConfig.directives.map(({ icon, ...item }) => item);
		applySell(await ui.remote.startSell({ directives, settings: ui.sellConfig.settings, timing: ui.sell.timing, restartJobId }));
	} catch (error) { ui.error = error.message; }
	finally { ui.sell.starting = false; ui.busy = false; }
}
async function refreshSellAuction() {
	if (!canRefreshSellAuction.value || ui.sell.refreshingAuction) return;
	ui.error = '';
	const request = ui.sell.running ? { jobId: ui.sell.id } : { session: ui.state.session, settings: ui.sellConfig.settings, timing: ui.sell.timing };
	try { applySell(await ui.remote.refreshSellAuction(request)); }
	catch (error) { ui.error = error.message; }
}
async function refreshSellContainers(keys) {
	if (!canRefreshSellAuction.value || ui.sell.refreshingContainers) return;
	ui.error = '';
	const request = ui.sell.running
		? { jobId: ui.sell.id, ...(Array.isArray(keys) && keys.length ? { keys } : {}) }
		: { session: ui.state.session, settings: ui.sellConfig.settings, timing: ui.sell.timing, ...(Array.isArray(keys) && keys.length ? { keys } : {}) };
	try { applySell(await ui.remote.refreshSellContainers(request)); }
	catch (error) { ui.error = error.message; }
}
async function updateSellContainers(containers) {
	if (!ui.remote) return;
	ui.error = '';
	try { applySell(await ui.remote.updateSellContainers({ containers })); }
	catch (error) { ui.error = error.message; }
}
async function skipSellCooldown() {
	if (!canSkipSellCooldown.value) return;
	ui.error = '';
	try { applySell(await ui.remote.skipSellCooldown(ui.sell.id)); }
	catch (error) { ui.error = error.message; }
}
async function toggleSelling({ id, enabled }) {
	if (!ui.sell.running) {
		editSell('directives', ui.sellConfig.directives.map(item => item.id === id ? { ...item, enabled } : item));
		return;
	}
	try { applySell(await ui.remote.toggleSell(ui.sell.id, id, enabled)); }
	catch (error) { ui.error = error.message; }
}
async function resumeSelling() {
	if (!canLaunchSell.value) return;
	ui.busy = true; ui.sell.starting = true; ui.error = '';
	try { applySell(await ui.remote.resumeSell(ui.sell.id, JSON.parse(JSON.stringify(ui.sell.timing)))); }
	catch (error) { ui.error = error.message; }
	finally { ui.sell.starting = false; ui.busy = false; }
}
async function disconnect(skipStop = false) {
	setPip(false);
	if (skipStop !== true) await stop();
	escapeInput?.close();
	escapeInput = undefined;
	try {
		if (!ui.remote?.isP2p) {
			const response = await fetch('/api/session', { method: 'DELETE' });
			if (!response.ok) throw new Error('Could not clear the saved session');
		}
		ui.remote.close(); ui.chatOverlay = []; ui.accessToasts = []; prevAccessById = new Map(); accessInitialized = false; accessToastHovered = false; ui.autoSellEnabled = false; ui.buildSupply = {}; ui.yourIp = ''; ui.yourConnId = ''; ui.ipGuard = { blocked: [], cooldowns: [] }; ui.globalSettings = { ...buildDefaults, guestEnabled: false, guestPassword: '', guestStreamEnabled: true, p2pEnabled: false, p2pRoomCode: '', p2pWebUrl: DEFAULT_P2P_WEB_URL, ipProtection: { cooldownEnabled: true, cooldownMaxAttempts: 3, cooldownSeconds: 60, autoBlockEnabled: true, autoBlockAttempts: 5, autoBlockMinutes: 60 }, knownIps: [] }; ui.p2p = { enabled: false, state: 'disabled', roomCode: '', webUrl: DEFAULT_P2P_WEB_URL, shareUrl: '', trackersConnected: 0, trackersTotal: 0, peers: 0, lastError: '' }; ui.access = { active: [], entries: [], hasMore: false, loadingOlder: false, olderLoaded: false, summary: { total: 0, owners: 0, guests: 0 } }; ui.journal = { entries: [], error: '', hasMore: false, loadingOlder: false, olderLoaded: false }; chatSession = undefined; ui.remote = null; ui.state = {}; ui.selected = null; ui.notice = ''; ui.error = ''; ui.loginError = '';
	} catch (error) { ui.error = error.message; }
}
async function act(action, fields = {}) {
	const quick = action === 'select-hotbar' || action === 'close-screen';
	if (quick ? !canHoldInput.value : !canAct.value) return false;
	if (['chat', 'command', 'open-inventory', 'select-hotbar'].includes(action) && ui.state.screen?.gameplay !== true) {
		ui.error = 'Close the current Minecraft screen or resume the game first.';
		return false;
	}
	ui.busy = true;
	ui.error = '';
	ui.notice = '';
	try {
		const result = await ui.remote.action(ui.state, action, fields);
		if (result.state) applyState(result.state);
		if (!quick) await new Promise(resolve => setTimeout(resolve, 650));
		if (!result.state) applyState(await ui.remote.state());
		return true;
	} catch (error) { ui.error = error.message; return false; }
	finally { ui.busy = false; }
}
function sendEscape() {
	if (ui.state.capabilities?.keyboardInput && escapeInput) {
		const key = { scan: 41, modifiers: 0, text: '' };
		escapeInput.key({ ...key, action: 1 });
		escapeInput.key({ ...key, action: 0 });
	} else if (ui.state.paused) void act('resume-game');
	else if (ui.state.screen?.interactive) void closeMenu();
}
const chatHistoryKey = `${__APP_SLUG_NAME__}:chat-history`;
let savedChatHistory = [];
try {
	const saved = JSON.parse(localStorage.getItem(chatHistoryKey));
	if (Array.isArray(saved)) savedChatHistory = saved.filter(item => typeof item === 'string' && item.trim()).slice(-50);
} catch { }
const chatHistory = reactive({ entries: savedChatHistory, index: -1, draft: '' });
const canChatHistoryUp = computed(() => chatHistory.entries.length > 0 && (chatHistory.index === -1 || chatHistory.index > 0));
const canChatHistoryDown = computed(() => chatHistory.index !== -1);
const chatSuggestions = reactive({ open: false, start: 0, end: 0, items: [], usage: '', selected: 0, dismissed: false });
let suggestSeq = 0;
let suggestTimer = null;
function clearChatSuggestions() {
	clearTimeout(suggestTimer);
	suggestSeq++;
	chatSuggestions.open = false;
	chatSuggestions.items = [];
	chatSuggestions.usage = '';
	chatSuggestions.selected = 0;
}
function closeChatSuggestions() {
	clearChatSuggestions();
	chatSuggestions.dismissed = false;
}
function dismissChatSuggestions() {
	clearChatSuggestions();
	chatSuggestions.dismissed = true;
}
async function requestChatSuggestions(text, cursor, explicit = false, autoApplySingle = false, inputEl = null) {
	const seq = ++suggestSeq;
	if (!canTypeChat.value || !ui.remote || !text || (!explicit && !text.startsWith('/'))) {
		clearChatSuggestions();
		return;
	}
	try {
		const res = await ui.remote.suggestChat(text, cursor, explicit);
		if (seq !== suggestSeq || ui.message !== text) return;
		const items = Array.isArray(res?.items) ? res.items : [];
		const usage = typeof res?.usage === 'string' ? res.usage : '';
		const start = Number.isInteger(res?.start) ? Math.max(0, Math.min(text.length, res.start)) : cursor;
		const end = Number.isInteger(res?.end) ? Math.max(start, Math.min(text.length, res.end)) : cursor;
		chatSuggestions.start = start;
		chatSuggestions.end = end;
		chatSuggestions.items = items;
		chatSuggestions.usage = usage;
		chatSuggestions.selected = 0;
		if (autoApplySingle && items.length === 1) {
			applyChatSuggestion(0, inputEl);
			return;
		}
		chatSuggestions.open = !chatSuggestions.dismissed && (items.length > 0 || Boolean(usage));
	} catch {
		if (seq === suggestSeq) clearChatSuggestions();
	}
}
function scheduleChatSuggestions(text, inputEl = null) {
	clearTimeout(suggestTimer);
	if (!text || !text.startsWith('/')) { clearChatSuggestions(); return; }
	const cursor = typeof inputEl?.selectionStart === 'number' ? inputEl.selectionStart : text.length;
	suggestTimer = setTimeout(() => { void requestChatSuggestions(text, cursor, false, false, inputEl); }, 60);
}
function handleChatCursor(inputEl = null) {
	if (!ui.message.startsWith('/') || chatSuggestions.dismissed) return;
	scheduleChatSuggestions(ui.message, inputEl);
}
function applyChatSuggestion(index, inputEl = null) {
	const item = chatSuggestions.items[index];
	if (!item) return;
	const text = ui.message;
	const start = Math.max(0, Math.min(text.length, chatSuggestions.start));
	const end = Math.max(start, Math.min(text.length, chatSuggestions.end));
	const next = text.slice(0, start) + item.text + text.slice(end);
	const nextCursor = start + item.text.length;
	ui.message = next;
	chatHistory.index = -1;
	chatSuggestions.dismissed = false;
	clearChatSuggestions();
	if (inputEl) {
		void nextTick(() => {
			try { inputEl.focus(); inputEl.setSelectionRange(nextCursor, nextCursor); } catch { }
		});
	}
	if (next.startsWith('/')) {
		void requestChatSuggestions(next, nextCursor, false, false, inputEl);
	}
}
function setChatMessage(value, inputEl = null) {
	ui.message = value;
	chatHistory.index = -1;
	chatSuggestions.dismissed = false;
	scheduleChatSuggestions(value, inputEl);
}
function recordChatHistory(text) {
	if (!text.trim()) return;
	if (chatHistory.entries.at(-1) !== text) {
		chatHistory.entries.push(text);
		if (chatHistory.entries.length > 50) chatHistory.entries.splice(0, chatHistory.entries.length - 50);
		try { localStorage.setItem(chatHistoryKey, JSON.stringify(chatHistory.entries)); } catch { }
	}
	chatHistory.index = -1;
	chatHistory.draft = '';
}
function stepChatHistory(direction, inputEl = null) {
	closeChatSuggestions();
	if (direction < 0) {
		if (!chatHistory.entries.length) return;
		if (chatHistory.index === -1) {
			chatHistory.draft = ui.message;
			chatHistory.index = chatHistory.entries.length - 1;
		} else if (chatHistory.index > 0) {
			chatHistory.index--;
		} else {
			return;
		}
		ui.message = chatHistory.entries[chatHistory.index];
	} else if (direction > 0) {
		if (chatHistory.index === -1) return;
		if (chatHistory.index < chatHistory.entries.length - 1) {
			chatHistory.index++;
			ui.message = chatHistory.entries[chatHistory.index];
		} else {
			chatHistory.index = -1;
			ui.message = chatHistory.draft;
		}
	}
	if (inputEl) {
		void nextTick(() => {
			const end = ui.message.length;
			try { inputEl.setSelectionRange(end, end); } catch { }
		});
	}
}
async function resolveChatBlocker(inputEl = null) {
	const blocker = chatBlocker.value;
	if (!blocker || ui.busy) return;
	if (blocker.kind === 'disabled') await enable();
	else if (blocker.kind === 'running') await stop();
	else if (blocker.kind === 'paused') await act('resume-game');
	else if (blocker.kind === 'inventory' || blocker.kind === 'screen') await sendEscape();
	void nextTick(() => {
		const target = inputEl || (ui.tab === 'chat' ? chatPageInput.value : null);
		if (target) { try { target.focus(); } catch { } }
		else chatDock.value?.focusMessage();
	});
}
function handleChatKeydown(event, inputEl = null) {
	if (event.altKey || event.ctrlKey || event.metaKey) return;
	const target = inputEl || event.target;
	if (event.key === 'Enter' && chatBlocker.value) {
		event.preventDefault();
		void resolveChatBlocker(target);
		return;
	}
	if (event.key === 'Tab') {
		event.preventDefault();
		if (chatSuggestions.open && chatSuggestions.items.length) {
			applyChatSuggestion(chatSuggestions.selected, target);
		} else if (ui.message) {
			chatSuggestions.dismissed = false;
			const cursor = typeof target?.selectionStart === 'number' ? target.selectionStart : ui.message.length;
			void requestChatSuggestions(ui.message, cursor, true, true, target);
		}
		return;
	}
	if (event.key === 'ArrowUp') {
		event.preventDefault();
		if (chatSuggestions.open && chatSuggestions.items.length) {
			chatSuggestions.selected = (chatSuggestions.selected - 1 + chatSuggestions.items.length) % chatSuggestions.items.length;
		} else {
			stepChatHistory(-1, target);
		}
		return;
	}
	if (event.key === 'ArrowDown') {
		event.preventDefault();
		if (chatSuggestions.open && chatSuggestions.items.length) {
			chatSuggestions.selected = (chatSuggestions.selected + 1) % chatSuggestions.items.length;
		} else {
			stepChatHistory(1, target);
		}
		return;
	}
	if (event.key === 'Escape') {
		event.preventDefault();
		if (chatSuggestions.open) {
			dismissChatSuggestions();
		} else {
			ui.message = '';
			chatHistory.index = -1;
			chatHistory.draft = '';
			closeChatSuggestions();
			target?.blur?.();
		}
		return;
	}
	if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') {
		if (ui.message.startsWith('/')) {
			void nextTick(() => handleChatCursor(target));
		}
	}
}
async function sendMessage() {
	if (!canAct.value || chatBlocker.value) return;
	const text = ui.message;
	if (!text.trim()) return;
	closeChatSuggestions();
	const sent = text.startsWith('/') ? await act('command', { text: text.slice(1) }) : await act('chat', { text });
	if (sent) {
		recordChatHistory(text);
		if (ui.message === text) ui.message = '';
	}
}
async function selectHotbar(slot) { await act('select-hotbar', { slot }); }
async function closeMenu() { desktop?.cancel(); ui.gesture = null; await act('close-screen'); }
function remember(item) {
	ui.selected = JSON.parse(JSON.stringify(item));
	ui.selectionGeneration = ui.state.screen?.generation;
	ui.selectionSession = ui.state.session;
	ui.confirmDrop = false;
}
async function selectItem(item, event) {
	remember(item);
	if (event?.shiftKey) await clickSelected('quick-move');
	else if (ui.mode !== 'inspect') await clickSelected(ui.mode);
}
async function activateItem(item) { if (ui.mode === 'inspect') { remember(item); await clickSelected('left'); } }
async function rightClickItem(item) { remember(item); await clickSelected('right'); }
async function clickSelected(mode, hotbarSlot) {
	if (interactionBlock.value || !canClick.value) return;
	await act('click-slot', { slot: selectedSlot.value, fingerprint: ui.selected.fingerprint, mode, hotbarSlot });
}
async function dropStack() { ui.confirmDrop = false; await clickSelected('drop-stack'); }
function beginGesture(item, event) {
	if (!canNative.value || item.slot === undefined || ![0, 2].includes(event.button)) return;
	event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
	const now = performance.now();
	ui.gesture = { pointer: event.pointerId, state: ui.state, generation: ui.state.screen.generation, button: event.button === 2 ? 'right' : 'left', shift: event.shiftKey, control: event.ctrlKey, doubleClick: lastPress.slot === item.slot && lastPress.button === event.button && now - lastPress.time < 250, path: [{ slot: item.slot, fingerprint: item.fingerprint }] };
	lastPress = { slot: item.slot, button: event.button, time: now };
	ui.pointerX = event.clientX + 12; ui.pointerY = event.clientY + 12;
}
function pointAt(event) {
	const tile = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-menu-slot]');
	if (!tile) return { slot: document.elementFromPoint(event.clientX, event.clientY)?.closest('.game-panel') ? -1 : -999, fingerprint: '' };
	const item = ui.state.screen?.slots.find(slot => slot.slot === Number(tile.dataset.menuSlot));
	return item ? { slot: item.slot, fingerprint: item.fingerprint } : null;
}
function movePointer(event) {
	ui.pointerX = event.clientX + 12; ui.pointerY = event.clientY + 12;
	const point = pointAt(event); ui.hoveredSlot = point?.slot;
	if (!ui.gesture || ui.gesture.pointer !== event.pointerId || !point) return;
	if (ui.gesture.path.at(-1).slot !== point.slot) ui.gesture.path.push(point);
	if (ui.gesture.path.length > 128) { ui.gesture = null; ui.error = 'Gesture too long; split it into smaller drags'; }
}
function endGesture(event) {
	if (!ui.gesture || ui.gesture.pointer !== event.pointerId) return;
	movePointer(event);
	const gesture = ui.gesture; ui.gesture = null;
	if (!gesture || !canNative.value) return;
	desktop.enqueue({ generation: gesture.generation, button: gesture.button, shift: gesture.shift, control: gesture.control, doubleClick: gesture.doubleClick, path: gesture.path }, gesture.state);
}
function cancelGesture() { ui.gesture = null; }
function containerKey(event) {
	const target = event.target instanceof Element ? event.target : null;
	if (event.defaultPrevented || document.querySelector(':popover-open, dialog:modal') || target?.closest('[data-local-keys], input, textarea, select, [contenteditable="true"]')) return;
	if (event.code === 'Escape') {
		event.preventDefault();
		if (ui.confirmStop) { cancelStopConfirm(); return; }
		sendEscape();
		return;
	}
	if (event.key === '/' && ui.tab !== 'chat') {
		event.preventDefault();
		if (!ui.message) ui.message = '/';
		editDock('collapsed', false);
		void nextTick(() => chatDock.value?.focusMessage());
		return;
	}
	if (ui.mode !== 'interact' || !canNative.value || !boardView.value || event.repeat) return;
	const menuTarget = target?.closest('[data-menu-slot]');
	const slot = menuTarget?.matches(':focus-visible') ? Number(menuTarget.dataset.menuSlot) : ui.hoveredSlot;
	const item = ui.state.screen.slots.find(item => item.slot === slot);
	if (!item || !(/^Digit[1-9]$/.test(event.code) || event.code === 'KeyQ')) return;
	event.preventDefault();
	const fields = { generation: ui.state.screen.generation, shift: event.shiftKey, control: event.ctrlKey, path: [{ slot, fingerprint: item.fingerprint }], key: event.code === 'KeyQ' ? 'drop' : 'hotbar' };
	if (fields.key === 'hotbar') fields.hotbarSlot = Number(event.code.slice(5)) - 1;
	desktop.enqueue(fields);
}
onMounted(async () => {
	window.addEventListener('resize', resizeViewport);
	window.addEventListener('orientationchange', handleOrientationChange);
	window.visualViewport?.addEventListener('resize', resizeViewport);
	document.addEventListener('focusout', handleFocusOut);
	window.addEventListener('popstate', restoreTab);
	window.addEventListener('hashchange', restoreTab);
	chatTimer = setInterval(() => {
		const now = Date.now();
		ui.chatOverlay = ui.chatOverlay.filter(message => message.expires > now);
		if (!accessToastHovered) ui.accessToasts = ui.accessToasts.filter(toast => toast.expires > now);
	}, 500);
	window.addEventListener('pointermove', movePointer); window.addEventListener('pointerup', endGesture); window.addEventListener('pointercancel', cancelGesture); window.addEventListener('blur', cancelGesture); window.addEventListener('keydown', containerKey);
	ui.connecting = true;
	try {
		const response = await fetch('/api/session');
		const contentType = response.headers.get('content-type') || '';
		if (response.ok && contentType.includes('application/json')) {
			const session = await response.json();
			applyGuestAccess(session);
			if (session.authenticated && !ui.p2pMode) await connect(true);
		} else {
			ui.staticHost = true;
			ui.p2pMode = true;
		}
	} catch {
		ui.staticHost = true;
		ui.p2pMode = true;
	}
	finally { ui.connecting = false; }
});
onUnmounted(() => { window.removeEventListener('resize', resizeViewport); window.removeEventListener('orientationchange', handleOrientationChange); window.visualViewport?.removeEventListener('resize', resizeViewport); document.removeEventListener('focusout', handleFocusOut); clearTimeout(viewportResetTimer); document.body.classList.remove('landscape-scroll-collapse'); document.documentElement.style.removeProperty('--app-height'); window.removeEventListener('popstate', restoreTab); window.removeEventListener('hashchange', restoreTab); clearInterval(chatTimer); clearTimeout(stopConfirmTimer); escapeInput?.close(); ui.remote?.close(); desktop?.cancel(); window.removeEventListener('pointermove', movePointer); window.removeEventListener('pointerup', endGesture); window.removeEventListener('pointercancel', cancelGesture); window.removeEventListener('blur', cancelGesture); window.removeEventListener('keydown', containerKey); });
</script>

<style>
@font-face { font-family: 'Game UI'; src: url('/game/ui.woff') format('woff'); font-weight: 100 900; font-display: swap; }
:root {
	--buy-dim-opacity: .3; --buy-icon-size: 42px; --buy-row-padding: 2px; --buy-meter-width: 76px; --market-field-width: 120px; --market-label-size: 12px; --market-dense-icon: 24px; --market-row-height: 32px; --market-item-width: 230px; --market-mobile-item-width: 140px; --market-chart-height: 90px; --market-distribution-height: 270px; --market-size-card-width: 220px; --market-size-track-height: 6px; --market-stripe: #ffffff04; --market-hover: #ffffff0c; --market-icon-size: 36px; --market-meta-size: 11px;
	--buy-row-hover: color-mix(in srgb, var(--accent) 18%, var(--dark-panel));
	--sell-disabled-opacity: .6;
	--auction-slot-size: 36px; --auction-slot-icon-size: 28px; --auction-item-brightness: 1.25; --auction-spare-color: #c0c0c0; --auction-control-size: 32px; --auction-footer-height: 44px; --auction-body-height: 280px; --auction-step-size: 12px; --auction-spinner-size: 16px; --auction-step-height: 25px; --auction-step-status-size: 10px; --auction-timeline-height: 150px; --auction-collection-color: #d4b2ff;
	color-scheme: dark;
	--bg: #252525; --text: #eee; --muted: #b5b5b5; --white: #fff; --accent: #ffff8b; --accent-dim: #8c8c66; --error: #ff8c8c; --online: #90e780;
	--buy-suggestions-width: 600px;
	--modal-backdrop: #000b;
	--panel: #c6c6c6; --panel-text: #303030; --panel-light: #fff; --panel-shadow: #555; --dark-panel: #171717ee; --dark-border: #080808;
	--board: #c6c6c6; --slot-bg: #8b8b8b; --slot-hover: #b0b0b0; --slot-label: #333; --slot-border: 2px solid; --slot-shadow: inset 2px 2px #373737, inset -2px -2px #fff; --slot-radius: 0; --slot-gap: 0px; --slot-edge: 2px; --slot-icon-size: 88.8889%; --slot-count-size: min(40cqw, 20px); --slot-number-size: min(25cqw, 10px);
	--button: #777; --button-light: #aaa; --button-shadow: #444; --button-active: #96966f; --input: #080808; --line: #444; --danger: #bf4040;
	--resume-bg: #356a37; --resume-hover: #478247;
	--gap-xs: 4px; --gap-sm: 8px; --gap: 16px; --gap-lg: 24px; --gap-xl: 40px; --radius-sm: 2px; --touch: 40px; --icon-size: 18px;
	--font: 15px/1.45 'Game UI', 'Lucida Console', monospace; --font-small: 10px/1 monospace; --font-count: bold clamp(12px, 2.8vw, 20px)/1 'Game UI', monospace; --font-code: 13px/1.6 monospace; --count-shadow: 2px 2px #202020;
	--max-width: 1600px; --sidebar-width: 280px; --board-width: 560px; --tooltip: #100010f5; --tooltip-border: #503090; --chat-height: 490px;
	--control-label-size: 13px; --control-border: 2px solid #111; --equipped-bg: #356d78; --equipped-border: #a4f0ff; --equipped-ring: inset 0 0 0 3px var(--equipped-border); --movement-pad-width: 260px;
	--tooltip-layer: 1000; --tooltip-max-width: 420px; --tooltip-frame: 2px solid var(--tooltip-border); --tooltip-shadow: 0 0 0 2px #160b20; --cursor-size: 36px;
	--dock-min-height: 160px; --dock-min-width: 240px; --dock-control: 32px; --dock-grip: 6px; --top-item-size: 24px; --vital-icon-size: 14px; --hud-status-width: 240px;
	--compact-chat-height: 240px; --chat-log-size: 12px; --chat-preview-size: 11px; --sell-content-width: 720px; --sell-inventory-width: 420px; --sell-card-width: 280px; --sell-editor-width: 640px; --delay-icon-size: 28px; --pip-width: 320px; --pip-min-width: 160px; --pip-shadow: 0 8px 24px rgb(0 0 0 / 55%); --world-panel-width: 336px; --world-touch: 44px; --world-screen-off: #000;
	--touch-stick-size: 152px; --touch-actions-width: 212px; --touch-key-min: 44px; --touch-key-size: 52px; --touch-actions-height: calc(2 * var(--touch-key-size) + var(--touch-key-min) + 2 * var(--gap-sm)); --touch-key-radius: 12px; --touch-jump-icon: 26px; --touch-edit-handle: 24px; --touch-edit-stick-min: 72px;
	--touch-portrait-stick-size: 184px; --touch-portrait-deck-min: 212px; --touch-grid-line: rgb(255 255 255 / 26%); --touch-grid-subline: rgb(255 255 255 / 10%);
	--landscape-nav-height: 30px; --landscape-menu-key-height: 28px;
	--menu-shortcut-width: 54px; --menu-shortcut-height: 34px; --touch-deck: #1a2222; --touch-key: #354443; --touch-jump: #47633a; --touch-edge: #70817e;
	--panel-gap: 12px; --nav-size: 12px; --status-size: 11px; --sidebar-narrow: 240px; --empty-height: 160px;
	--status-layer: 20; --status-width: 460px;
	--minecraft-text: #ffffff;
	--chat-overlay-width: 360px; --chat-overlay-bg: #101010b3; --chat-toast-height: 24dvh; --chat-overlay-font: 11.5px/1.4 'Game UI', monospace;
	--hud-slot: 44px; --hud-frame: 2px; --hud-bg: #161616f5; --hud-meter-height: 12px; --hud-xp-height: 5px; --hud-level-size: 12px;
	--inventory-label-size: clamp(10px, 1.4vw, 16px);
	--price-listed: #80bfff; --price-tax: #f0b55a; --price-final: #ff8888; --tax-input-width: 100px;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; background: var(--bg); }
body { margin: 0; background: var(--bg); color: var(--text); font: var(--font); }
body.landscape-scroll-collapse { min-height: calc(100lvh + 1px); overscroll-behavior-y: none; }
body:has(dialog[open]) { overflow: hidden; overscroll-behavior: none; }
button, input, select, textarea { font: inherit; color: inherit; border-radius: 0; }
@supports (-webkit-touch-callout: none) {
	input:not([type='checkbox']):not([type='radio']):not([type='range']),
	select,
	textarea {
		font-size: max(16px, 1em) !important;
	}
}
button { cursor: pointer; }
[data-tap-mode='inspect'] .tile { cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='24' height='24'%3E%3Cpath d='M9 2h6v7h7v6h-7v7H9v-7H2V9h7Z' fill='white' stroke='black' stroke-width='2'/%3E%3C/svg%3E") 12 12, crosshair; }
[data-tap-mode='interact'] .tile { cursor: default; }
[data-tap-mode='interact'] .tile:active { cursor: grabbing; }
[data-tap-mode='left'] .tile { cursor: crosshair; }
[data-tap-mode='right'] .tile { cursor: cell; }
[data-tap-mode='quick-move'] .tile { cursor: alias; }
.interaction-blocked[data-tap-mode] .tile { cursor: not-allowed; }
button:disabled { cursor: default; opacity: .5; }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
input, select, textarea { min-height: var(--touch); padding: var(--gap-sm); border: 2px solid var(--line); background: var(--input); min-width: 0; }
input, textarea { width: 100%; }
textarea, pre { font: var(--font-code); tab-size: 2; }
textarea { resize: vertical; }
h1, h2, h3, p { margin: 0; }
h1 { font-size: 20px; font-weight: normal; }
h2, h3 { font-size: 16px; font-weight: normal; }
.game-button { display: inline-flex; align-items: center; justify-content: center; gap: var(--gap-sm); min-height: var(--touch); padding: var(--gap-sm) var(--gap); border: 2px solid #111; background: var(--button); color: var(--white); box-shadow: inset 2px 2px var(--button-light), inset -2px -2px var(--button-shadow); text-shadow: 2px 2px #333; }
.game-button:hover:not(:disabled), .game-button.active { background: var(--button-active); color: var(--accent); border-color: var(--white); }
.game-button:active:not(:disabled) { box-shadow: inset 2px 2px var(--button-shadow); }
.game-button.stop-button { background: var(--danger); }
.resume-button { --button: var(--resume-bg); --button-active: var(--resume-hover); }
.game-panel { background: var(--panel); color: var(--panel-text); border: 3px solid #111; padding: var(--gap); box-shadow: inset 3px 3px var(--panel-light), inset -3px -3px var(--panel-shadow); }
.item-slot { background: var(--slot-bg); box-shadow: var(--slot-shadow); }
.item-slot.equipped { background: var(--equipped-bg); box-shadow: var(--equipped-ring); }
.container-panel { width: 100%; max-width: var(--board-width); align-self: center; }
.view-actions { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--gap); }
@container (max-width: 760px) { .container-panel { padding: var(--gap-sm); } }
.dark-panel { background: var(--dark-panel); border: 2px solid var(--dark-border); padding: var(--gap); min-width: 0; }
.text-button { display: inline-flex; align-items: center; justify-content: center; gap: var(--gap-xs); min-height: var(--touch); background: transparent; color: inherit; border: 0; padding: var(--gap-xs) var(--gap-sm); }
.text-button:hover { color: var(--accent); }
.square-button { width: var(--dock-control); height: var(--dock-control); min-height: var(--dock-control); padding: 0; flex: none; }
.info-button { width: var(--touch); height: var(--touch); padding: 0; color: var(--muted); }
.info-symbol { display: grid; place-items: center; width: var(--icon-size); height: var(--icon-size); border: 1px solid currentColor; border-radius: 50%; line-height: 1; }
.info-popover { max-width: min(var(--tooltip-max-width), calc(100vw - 2 * var(--gap))); max-height: 60dvh; overflow-y: auto; padding: var(--gap); background: var(--dark-panel); color: var(--text); border: 1px solid var(--line); font-size: var(--control-label-size); }
.error { color: var(--error); }
.online { color: var(--online); }
.muted { color: var(--muted); }
.panel-heading { display: flex; align-items: center; justify-content: space-between; gap: var(--gap-sm); }
.state-pill { border: 1px solid currentColor; padding: var(--gap-xs) var(--gap-sm); font-size: var(--control-label-size); }
.panel-heading > span { color: var(--muted); font-size: 12px; }
.composer { display: flex; gap: var(--gap-sm); padding-top: var(--gap-sm); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
img { image-rendering: pixelated; }
</style>

<style scoped>
.login-details {
	color: var(--muted);
	font-size: 0.875rem;
}
.login-details summary {
	cursor: pointer;
}
.login-steps {
	display: grid;
	gap: 0.4em;
	margin: 0.5em 0 0;
	padding: 0;
	max-block-size: 12em;
	overflow-y: auto;
	list-style: none;
}
.login-steps li {
	display: grid;
	grid-template-columns: 5ch 1fr;
	gap: 0.75em;
}
.login-steps time {
	font-variant-numeric: tabular-nums;
}

.app-shell { height: var(--app-height, 100dvh); display: grid; grid-template-areas: 'body' 'hud' 'chat'; grid-template-rows: minmax(0, 1fr) auto clamp(var(--dock-min-height), var(--chat-bottom), 60dvh); padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); }
.app-shell.landscape-control { position: sticky; top: 0; }
.app-shell.chat-collapsed { grid-template-rows: minmax(0, 1fr) auto 0; }
.app-shell.dock-right { grid-template-areas: 'body chat' 'hud chat'; grid-template-columns: minmax(0, 1fr) clamp(var(--dock-min-width), var(--chat-side), 60vw); grid-template-rows: minmax(0, 1fr) auto; }
.app-shell.dock-right.chat-collapsed { grid-template-columns: minmax(0, 1fr) 0; }
.chat-dock { grid-area: chat; position: relative; display: flex; min-width: 0; min-height: 0; background: #141414; }
.chat-dock.with-pip { padding-top: var(--dock-grip); }
.chat-dock.with-pip :deep(.dock-chat) { padding-top: 0; border-right: 1px solid color-mix(in srgb, var(--line) 65%, transparent); }
.pip-dock { position: relative; flex: none; width: min(var(--pip-width), 40%, max(25%, 100% - var(--dock-min-width))); }
.dock-right .chat-dock { flex-direction: column; }
.dock-right .chat-dock.with-pip { padding-top: 0; padding-left: var(--dock-grip); }
.dock-right .chat-dock.with-pip :deep(.dock-chat) { padding-left: 0; border-right: 0; border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent); }
.dock-right .pip-dock { order: -1; width: 100%; aspect-ratio: 16 / 9; max-height: 50%; }
.control-shell button, .control-shell .compact-session, .control-shell :deep(.world-controls) {
	-webkit-user-select: none;
	user-select: none;
	-webkit-touch-callout: none;
}
.control-shell button { touch-action: manipulation; }
.control-shell .compact-session { touch-action: pan-y pinch-zoom; overscroll-behavior: contain; }
.app-body { grid-area: body; position: relative; width: 100%; max-width: var(--max-width); margin-inline: auto; min-height: 0; min-width: 0; overflow: auto; scrollbar-gutter: stable; padding: var(--gap-sm); container-type: inline-size; }
.app-body:has(dialog[open]) { overflow: hidden; overscroll-behavior: none; }
.app-body.chat-page, .app-body.world-page { display: flex; flex-direction: column; max-width: none; overflow: hidden; scrollbar-gutter: auto; }
.chat-page > .topbar, .chat-page > .toolbar, .chat-page > .message-bar { flex: none; }
.app-body.world-page { overflow: auto; touch-action: manipulation; }
.world-page .workspace, .chat-page .workspace { flex: 1; min-height: 0; width: 100%; align-items: stretch; }
.chat-page .main-view { min-height: 0; }
.chat-page .chat-view { flex: 1; min-height: 0; gap: 0; }
.chat-view :deep(.chat-log) { flex: 1; min-height: 0; height: auto; }
.chat-view > .chat-view-header, .chat-view > .composer { flex: none; }
.body-overlay { grid-area: body; position: relative; min-width: 0; min-height: 0; pointer-events: none; z-index: var(--status-layer); }
.status-cycle { padding: 2px 5px; gap: 7px; min-height: 28px; border-radius: var(--radius-sm); }
.status-cycle.hud-hidden { opacity: .5; filter: saturate(.45); }
.status-cycle:hover, .top-hotbar:hover { background: var(--market-hover); }
.topbar { display: flex; align-items: center; flex-wrap: nowrap; gap: 0; min-height: 40px; padding: 5px 2px; border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent); margin-bottom: 0; }
.topbar #header-session-controls, .topbar .session-controls { display: contents; }
.brand { order: 1; display: inline-flex; align-items: center; gap: 7px; flex: none; min-width: 0; }
.brand-name { font-size: 15px; letter-spacing: .02em; color: var(--white); white-space: nowrap; }
.connection { display: inline-flex; align-items: center; flex: none; }
.status-indicator { display: inline-flex; align-items: center; justify-content: center; width: 12px; height: 12px; cursor: default; }
.status-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--muted); }
.status-indicator.running .status-dot, .running-dot { background: var(--online); box-shadow: 0 0 0 2px color-mix(in srgb, var(--online) 22%, transparent); }
.status-indicator.paused .status-dot, .paused-dot { background: var(--accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 26%, transparent); }
.status-indicator.offline .status-dot, .offline-dot { background: var(--error); box-shadow: 0 0 0 2px color-mix(in srgb, var(--error) 24%, transparent); }
.top-stats { order: 2; display: inline-flex; align-items: center; gap: 6px; flex: none; min-height: 28px; margin-left: 10px; margin-right: 8px; padding-left: 10px; border-left: 1px solid color-mix(in srgb, var(--line) 55%, transparent); }
.telemetry-divider { width: 1px; height: 12px; background: color-mix(in srgb, var(--line) 65%, transparent); flex: none; }
.top-money { display: flex; align-items: center; color: var(--accent); font-size: var(--control-label-size); font-variant-numeric: tabular-nums; white-space: nowrap; }
.top-connections {
	order: 3;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	min-height: 26px;
	padding: 2px 8px;
	margin-left: 6px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #171717;
	color: var(--text);
	font-size: 11px;
	font-variant-numeric: tabular-nums;
	line-height: 1;
	flex: none;
	cursor: pointer;
}
.top-connections :deep(svg) { width: 13px; height: 13px; color: var(--muted); flex: none; }
.top-connections.has-guests {
	border-color: color-mix(in srgb, var(--online) 45%, var(--line));
	background: color-mix(in srgb, var(--online) 10%, #141414);
	color: var(--online);
}
.top-connections.has-guests :deep(svg) { color: var(--online); }
.top-connections:hover {
	border-color: var(--accent-dim);
	background: #22221a;
	color: var(--accent);
}
.top-connections:hover :deep(svg) { color: var(--accent); }
.top-connections-count { font-weight: normal; }
.top-connections.is-guest-trigger { anchor-name: --guest-connections-trigger; }
.connections-popover[popover]:not(:popover-open) { display: none; }
.connections-popover[popover]:popover-open {
	inset: 46px var(--gap-sm) auto auto;
	margin: 0;
	padding: 0;
	width: 172px;
	border: 1px solid var(--line);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	display: flex;
	flex-direction: column;
}
@supports (top: anchor(bottom)) {
	.connections-popover[popover]:popover-open {
		position-anchor: --guest-connections-trigger;
		inset: auto;
		top: anchor(bottom);
		left: anchor(left);
		margin-top: 6px;
		position-try-fallbacks: flip-inline, flip-block;
	}
}
.conn-pop-head {
	display: flex;
	align-items: center;
	gap: 7px;
	padding: 8px 10px;
	background: #1a1a1a;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	font-size: 11.5px;
	color: var(--white);
}
.conn-pop-head :deep(svg) { width: 13px; height: 13px; color: var(--online); flex: none; }
.conn-pop-rows {
	display: flex;
	flex-direction: column;
	padding: 6px 10px;
	gap: 4px;
}
.conn-pop-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	font-size: 11.5px;
}
.conn-pop-label { color: var(--muted); }
.conn-pop-value { color: var(--white); font-variant-numeric: tabular-nums; }
.conn-pop-value.is-guest { color: var(--accent); }
.session-actions { order: 4; margin-left: auto; display: inline-flex; align-items: center; gap: 5px; flex: none; }
.session-group { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.session-group-divider { width: 1px; height: 16px; margin-inline: 2px; background: color-mix(in srgb, var(--line) 65%, transparent); flex: none; }
.menu-trigger { order: 5; position: relative; margin-left: 20px; anchor-name: --app-menu-trigger; }
.menu-alert-dot { position: absolute; top: 3px; right: 3px; width: 7px; height: 7px; border-radius: 50%; background: var(--error); box-shadow: 0 0 0 2px var(--bg); pointer-events: none; }
.mobile-menu-trigger { position: relative; flex: none; width: 38px; padding: 0; border-bottom-color: transparent; color: var(--text); }
.topbar:has(.session-actions) .menu-trigger::before { content: ''; position: absolute; left: -10px; top: 5px; bottom: 5px; width: 1px; background: color-mix(in srgb, var(--line) 65%, transparent); pointer-events: none; }
.topbar:not(:has(.session-actions)) .menu-trigger { margin-left: auto; }
.dock-toggle { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 28px; padding: 0 7px; border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent; color: var(--muted); font-size: var(--status-size); white-space: nowrap; flex: none; }
.dock-toggle :deep(svg) { width: 16px; height: 16px; }
.dock-toggle:hover:not(:disabled) { color: var(--white); background: var(--market-hover); }
.dock-toggle[aria-pressed='true'] { color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); border-color: color-mix(in srgb, var(--accent-dim) 45%, transparent); }
.dock-toggle.square-button { width: 28px; height: 28px; min-height: 28px; padding: 0; }
.top-hotbar { min-height: 28px; padding: 2px 4px; border-radius: var(--radius-sm); flex: none; }
.top-hotbar[aria-pressed='false'] { opacity: .45; filter: saturate(.4); }
.hotbar-icon { position: relative; display: inline-grid; place-items: center; width: 22px; height: 22px; }
.hotbar-icon img { width: 20px; height: 20px; object-fit: contain; display: block; }
.hotbar-icon :deep(svg) { width: 17px; height: 17px; color: var(--text); }
.hotbar-icon .slot-index { position: absolute; right: -2px; bottom: -2px; font: bold 10px/1 'Game UI', monospace; color: var(--white); text-shadow: 1px 1px #000, -1px 0 #000, 0 -1px #000, 1px 0 #000, 0 1px #000; pointer-events: none; }
#header-session-controls:empty { display: none; }
.topbar .session-actions .game-button { min-height: 28px; padding: 3px 9px; font-size: var(--status-size); gap: 5px; white-space: nowrap; border: 1px solid color-mix(in srgb, var(--line) 95%, transparent); border-radius: var(--radius-sm); background: #2c2c2c; color: var(--text); box-shadow: none; text-shadow: none; }
.topbar .session-actions .game-button:hover:not(:disabled) { background: #3a3a3a; color: var(--white); border-color: var(--muted); }
.topbar .session-actions .game-button :deep(svg) { width: 14px; height: 14px; }
.topbar .session-actions .enable-button, .topbar .session-actions .resume-button { background: #234926; border-color: #467d4a; color: #e2ffe4; }
.topbar .session-actions .enable-button:hover:not(:disabled), .topbar .session-actions .resume-button:hover:not(:disabled) { background: #2f6133; border-color: var(--online); color: var(--white); }
.topbar .session-actions .close-screen-button { background: #473717; border-color: #8f6e2d; color: #ffefc2; }
.topbar .session-actions .close-screen-button:hover:not(:disabled) { background: #5c471e; border-color: var(--accent); color: var(--white); }
.topbar .session-actions .stop-button { background: #5a2020; border-color: #9e4242; color: #ffd9d9; }
.topbar .session-actions .stop-button:hover:not(:disabled), .topbar .session-actions .confirm-stop-button { background: var(--danger); border-color: var(--error); color: var(--white); }
.topbar .session-actions.confirming .game-button { width: auto; padding: 3px 9px; gap: 4px; }
.topbar .session-actions.confirming .game-button span { position: static; width: auto; height: auto; overflow: visible; clip-path: none; white-space: nowrap; }
.enable-button { --button: var(--resume-bg); --button-active: var(--resume-hover); }
.app-menu[popover]:not(:popover-open) { display: none; }
.app-menu[popover]:popover-open {
	inset: 46px var(--gap-sm) auto auto;
	margin: 0;
	padding: 0;
	width: min(264px, calc(100vw - 2 * var(--gap-sm)));
	border: 1px solid var(--line);
	border-radius: var(--radius-sm);
	background: #151515;
	box-shadow: var(--pip-shadow);
	display: flex;
	flex-direction: column;
}
@supports (top: anchor(bottom)) {
	.app-menu[popover]:popover-open {
		position-anchor: --app-menu-trigger;
		inset: auto;
		top: anchor(bottom);
		right: anchor(right);
		margin-top: 6px;
		position-try-fallbacks: flip-inline, flip-block;
	}
}
.menu-section { padding: 8px; }
.menu-section + .menu-section { border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent); }
.menu-identity { display: flex; flex-direction: column; gap: 5px; padding: 10px 12px; background: color-mix(in srgb, var(--input) 55%, transparent); }
.menu-user { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.menu-user strong { font-size: 13px; color: var(--white); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.menu-badge { font-size: 10px; color: var(--muted); padding: 1px 5px; border: 1px solid var(--line); border-radius: var(--radius-sm); white-space: nowrap; }
.menu-statuses { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: var(--status-size); color: var(--muted); }
.menu-status { display: inline-flex; align-items: center; gap: 6px; }
.menu-status :deep(svg) { width: 12px; height: 12px; flex: none; }
.menu-status-link { padding: 1px 6px; margin-left: -6px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--muted); font: inherit; cursor: pointer; }
.menu-status-link:hover { background: var(--market-hover); color: var(--white); }
.menu-status.paused-text { color: var(--accent); font-weight: bold; }
.menu-status.warn-text { color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); padding: 1px 6px; border-radius: var(--radius-sm); }
.menu-items { display: flex; flex-direction: column; gap: 2px; padding: 4px; }
.menu-item { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 32px; padding: 4px 8px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--text); font-size: var(--nav-size); text-align: left; }
.menu-item :deep(svg) { width: 15px; height: 15px; color: var(--muted); flex: none; }
.menu-sprite { width: 14px; height: 14px; object-fit: contain; flex: none; }
.menu-hotbar-icon { width: 18px; height: 18px; flex: none; }
.menu-hotbar-icon img { width: 16px; height: 16px; }
.menu-hotbar-icon :deep(svg) { width: 15px; height: 15px; }
.menu-hotbar-icon .slot-index { font-size: 9px; right: -2px; bottom: -2px; }
.menu-state-cap { text-transform: capitalize; }
.menu-item:hover:not(:disabled) { background: var(--market-hover); color: var(--white); }
.menu-item:hover:not(:disabled) :deep(svg) { color: var(--white); }
.menu-item[aria-pressed='true'] { color: var(--accent); }
.menu-item[aria-pressed='true'] :deep(svg) { color: var(--accent); }
.menu-item-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.menu-item-state { font-size: var(--status-size); color: var(--muted); padding: 1px 6px; border-radius: var(--radius-sm); background: color-mix(in srgb, var(--input) 70%, transparent); }
.menu-item[aria-pressed='true'] .menu-item-state { color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
.menu-switch { position: relative; flex: none; width: 28px; height: 16px; border: 1px solid color-mix(in srgb, var(--line) 90%, transparent); border-radius: 2px; background: #101010; transition: background .15s ease, border-color .15s ease; }
.menu-switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 10px; height: 10px; border-radius: 1px; background: var(--muted); transition: transform .15s ease, background .15s ease; }
.menu-item[aria-pressed='true'] .menu-switch { background: color-mix(in srgb, var(--accent) 18%, #181818); border-color: color-mix(in srgb, var(--accent) 55%, transparent); }
.menu-item[aria-pressed='true'] .menu-switch::after { transform: translateX(12px); background: var(--accent); }
.menu-item.positive-item { color: var(--online); }
.menu-item.positive-item :deep(svg) { color: var(--online); }
.menu-item.positive-item:hover:not(:disabled) { color: #e2ffe4; background: color-mix(in srgb, var(--resume-bg) 40%, transparent); }
.menu-item.danger-item { color: var(--error); }
.menu-item.danger-item :deep(svg) { color: var(--error); }
.menu-item.danger-item:hover:not(:disabled) { color: #ffd9d9; background: color-mix(in srgb, var(--danger) 25%, transparent); }
.menu-item.danger-item:hover:not(:disabled) :deep(svg) { color: #ffd9d9; }
.menu-footer { display: flex; align-items: center; justify-content: center; gap: 6px; padding: 7px 10px; font-size: 10px; letter-spacing: .01em; white-space: nowrap; color: color-mix(in srgb, var(--muted) 78%, transparent); background: color-mix(in srgb, var(--input) 40%, transparent); }
.menu-footer-sep { opacity: .45; }
.settings-panel {
	display: flex;
	flex-direction: column;
	gap: 16px;
	width: 100%;
	max-width: 1020px;
	margin-inline: auto;
	padding: 2px 0 18px;
	container-type: inline-size;
}
.cp-hero {
	position: relative;
	display: flex;
	flex-direction: column;
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 6px;
	overflow: hidden;
}
.cp-hero::before {
	content: '';
	position: absolute;
	inset: 0 0 auto 0;
	height: 2px;
	background: linear-gradient(90deg, transparent, var(--accent-dim) 22%, var(--accent) 50%, var(--accent-dim) 78%, transparent);
	opacity: .8;
	pointer-events: none;
}
.cp-hero-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	flex-wrap: wrap;
	padding: 14px 16px;
}
.cp-hero-identity {
	display: flex;
	align-items: center;
	gap: 12px;
	min-width: 0;
}
.cp-hero-emblem {
	display: grid;
	place-items: center;
	width: 34px;
	height: 34px;
	flex: none;
	border-radius: 5px;
	background: linear-gradient(145deg, #1f1f18, #111111);
	border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--line));
	color: var(--accent);
}
.cp-hero-emblem :deep(svg) { width: 16px; height: 16px; }
.cp-hero-heading {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}
.cp-hero-heading h1 {
	font-size: 16px;
	line-height: 1.2;
	color: var(--white);
	letter-spacing: .015em;
}
.cp-hero-sub {
	display: flex;
	align-items: center;
	gap: 6px;
	font-size: 11px;
	color: var(--muted);
}
.cp-hero-player { color: var(--text); }
.cp-hero-sep { opacity: .45; }
.cp-hero-bar {
	padding: 10px 16px;
	background: #101010;
	border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.cp-status-pill {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	padding: 3px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 999px;
	background: #101010;
	color: var(--muted);
	font-size: 11px;
}
.cp-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: currentColor;
	flex: none;
}
.cp-status-pill.is-online { color: var(--online); border-color: color-mix(in srgb, var(--online) 40%, var(--line)); background: color-mix(in srgb, var(--online) 10%, #101010); }
.cp-status-pill.is-warn { color: var(--accent); border-color: color-mix(in srgb, var(--accent-dim) 60%, var(--line)); background: color-mix(in srgb, var(--accent) 10%, #101010); }
.cp-status-pill.is-error { color: var(--error); border-color: color-mix(in srgb, var(--error) 45%, var(--line)); background: color-mix(in srgb, var(--error) 10%, #101010); }

.cp-layout {
	display: flex;
	flex-direction: column;
	gap: 14px;
	min-width: 0;
}
.cp-rail {
	display: flex;
	flex-direction: column;
	gap: 12px;
	min-width: 0;
}
.cp-nav {
	display: grid;
	grid-auto-flow: column;
	grid-auto-columns: minmax(0, 1fr);
	gap: 3px;
	padding: 3px;
	border: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	border-radius: 5px;
	background: #121212;
}
.cp-nav-item {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-width: 0;
	min-height: 34px;
	padding: 5px 8px;
	border: 1px solid transparent;
	border-radius: 4px;
	background: transparent;
	color: var(--muted);
	font-size: 11.5px;
	white-space: nowrap;
	text-align: left;
}
.cp-nav-item :deep(svg) { width: 14px; height: 14px; flex: none; opacity: .8; }
.cp-nav-item:hover { color: var(--white); background: var(--market-hover); }
.cp-nav-item.active {
	background: color-mix(in srgb, var(--accent) 12%, #191919);
	border-color: color-mix(in srgb, var(--accent) 32%, transparent);
	color: var(--accent);
}
.cp-nav-item.active :deep(svg) { opacity: 1; }
.cp-nav-text {
	display: flex;
	flex-direction: column;
	min-width: 0;
	gap: 1px;
}
.cp-nav-label {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
}
.cp-nav-sub {
	display: none;
	font-size: 10px;
	color: color-mix(in srgb, var(--muted) 78%, transparent);
	overflow: hidden;
	text-overflow: ellipsis;
}
.cp-nav-item.active .cp-nav-sub {
	color: color-mix(in srgb, var(--accent) 65%, var(--muted));
}
.cp-nav-badge {
	padding: 0 5px;
	border-radius: 2px;
	font-size: 10px;
	line-height: 1.5;
	font-variant-numeric: tabular-nums;
	flex: none;
}
.cp-nav-badge.is-online { background: color-mix(in srgb, var(--online) 18%, #121212); color: var(--online); }
.cp-nav-badge.is-error { background: color-mix(in srgb, var(--error) 18%, #121212); color: var(--error); }
.cp-rail-credit {
	display: none;
	flex-direction: column;
	gap: 2px;
	padding: 2px 10px;
	font-size: 10.5px;
	line-height: 1.4;
	color: color-mix(in srgb, var(--muted) 72%, transparent);
}
.cp-footer {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 7px;
	padding: 6px 0 4px;
	font-size: 11px;
	color: color-mix(in srgb, var(--muted) 75%, transparent);
}
.cp-content {
	display: flex;
	flex-direction: column;
	gap: 14px;
	min-width: 0;
}
.cp-group {
	display: flex;
	flex-direction: column;
	gap: 12px;
	min-width: 0;
}
@container (max-width: 440px) {
	.cp-nav-item {
		flex-direction: column;
		gap: 3px;
		padding: 6px 4px;
		font-size: 10.5px;
	}
	.cp-nav-badge {
		position: absolute;
		top: 3px;
		right: 4px;
	}
	.cp-nav-item { position: relative; }
}
@container (min-width: 760px) {
	.cp-layout {
		display: grid;
		grid-template-columns: 204px minmax(0, 1fr);
		align-items: start;
		gap: 20px;
	}
	.cp-rail {
		position: sticky;
		top: 8px;
	}
	.cp-nav {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 3px;
		padding: 5px;
	}
	.cp-nav-item {
		width: 100%;
		justify-content: flex-start;
		min-height: 44px;
		padding: 7px 10px;
		gap: 10px;
		font-size: 12.5px;
	}
	.cp-nav-text { flex: 1; }
	.cp-nav-sub { display: block; }
	.cp-rail-credit { display: flex; }
	.cp-footer { display: none; }
}

.cp-card {
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
	border-radius: 6px;
	overflow: hidden;
	scroll-margin-top: 14px;
}
.cp-card-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 10px 14px;
	background: #181818;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.cp-card-title {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	min-width: 0;
}
.cp-card-icon {
	width: 14px;
	height: 14px;
	color: var(--muted);
	flex: none;
}
.cp-card-header h2 {
	font-size: 13px;
	font-weight: normal;
	color: var(--white);
	letter-spacing: .01em;
}
.cp-card-meta { color: var(--muted); font-size: 11px; }
.cp-card-body { padding: 12px 14px; }
.cp-guest-note { font-size: 12px; }
.cp-settings-list {
	display: flex;
	flex-direction: column;
	padding: 0;
}
.cp-setting-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
	padding: 12px 14px;
}
.cp-setting-row + .cp-setting-row {
	border-top: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
}
.cp-toggle-row { cursor: pointer; }
.cp-toggle-row:hover { background: rgb(255 255 255 / 2.2%); }
.cp-setting-info {
	display: flex;
	flex-direction: column;
	gap: 3px;
	min-width: 0;
}
.cp-setting-title {
	font-size: 12.5px;
	color: var(--white);
}
.cp-setting-desc {
	font-size: 11px;
	color: var(--muted);
	line-height: 1.4;
}
.cp-switch-wrap {
	position: relative;
	display: inline-flex;
	align-items: center;
	flex: none;
}
.cp-toggle-input {
	position: absolute;
	inset: 0;
	z-index: 1;
	width: 100%;
	height: 100%;
	margin: 0;
	opacity: 0;
	cursor: pointer;
}
.cp-switch {
	position: relative;
	width: 36px;
	height: 20px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 2px;
	background: #101010;
	pointer-events: none;
	transition: background .15s ease, border-color .15s ease;
}
.cp-switch::after {
	content: '';
	position: absolute;
	top: 2px;
	left: 2px;
	width: 14px;
	height: 14px;
	border-radius: 1px;
	background: var(--muted);
	transition: transform .15s ease, background .15s ease;
}
.cp-toggle-input:checked + .cp-switch {
	background: color-mix(in srgb, var(--accent) 18%, #181818);
	border-color: color-mix(in srgb, var(--accent) 55%, transparent);
}
.cp-toggle-input:checked + .cp-switch::after {
	transform: translateX(16px);
	background: var(--accent);
}
.cp-toggle-input:disabled {
	cursor: not-allowed;
}
.cp-toggle-input:disabled + .cp-switch {
	opacity: .45;
}
.cp-toggle-input:focus-visible + .cp-switch {
	outline: 2px solid var(--accent);
	outline-offset: 2px;
}
.cp-segmented {
	display: inline-flex;
	flex: none;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #101010;
	overflow: hidden;
}
.cp-seg-btn {
	min-height: 26px;
	padding: 2px 10px;
	border: 0;
	background: transparent;
	color: var(--muted);
	font-size: 11.5px;
	white-space: nowrap;
}
.cp-seg-btn + .cp-seg-btn {
	border-left: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
}
.cp-seg-btn:hover { color: var(--white); background: var(--market-hover); }
.cp-seg-btn.active {
	background: color-mix(in srgb, var(--accent) 16%, #181818);
	color: var(--accent);
}
.cp-reset-actions {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	flex: none;
}
.top-update-pill {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	min-height: 26px;
	padding: 2px 9px;
	margin-left: 8px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 70%, transparent);
	border-radius: 3px;
	background: #2b2917;
	color: var(--accent);
	font-size: 11px;
	text-decoration: none;
	white-space: nowrap;
}
.top-update-pill:hover {
	background: #3a371d;
	border-color: var(--accent);
	color: var(--white);
}
.top-update-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--accent);
	flex: none;
}
.update-status-pill {
	padding: 2px 8px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 60%, transparent);
	border-radius: 999px;
	background: #2b2917;
	color: var(--accent);
	font-size: 11px;
}
.cp-nested-row {
	padding-left: 28px;
}
.update-details-block {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 12px 14px;
	border-top: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
}
.update-detail-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	font-size: 12px;
	color: var(--muted);
}
.update-detail-row strong {
	font-weight: normal;
	color: var(--text);
}
.update-version-link {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	color: var(--text);
	text-decoration: none;
}
.update-version-link:hover {
	color: var(--white);
	text-decoration: underline;
}
.update-version-link.is-available {
	color: var(--accent);
}
.update-beta-tag {
	padding: 1px 5px;
	border-radius: 2px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 60%, transparent);
	background: #252212;
	color: var(--accent);
	font-size: 9.5px;
	text-transform: uppercase;
	letter-spacing: .04em;
}
.update-error {
	margin: 2px 0 0;
	color: var(--error);
	font-size: 11.5px;
}
.update-actions {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
	margin-top: 4px;
}
.update-actions a.inv-btn {
	text-decoration: none;
}
.cp-warning {
	margin: 0 14px 12px;
	padding: 9px 12px;
	border: 1px solid color-mix(in srgb, var(--error) 35%, var(--line));
	border-left: 2px solid var(--error);
	border-radius: 4px;
	background: color-mix(in srgb, var(--danger) 12%, #111111);
	color: var(--muted);
	font-size: 11px;
	line-height: 1.45;
}
.cp-warning strong {
	color: var(--error);
	font-weight: normal;
}
.buy-confirm-dialog {
	width: min(440px, calc(100vw - 24px));
	max-height: calc(100dvh - 24px);
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 4px;
	background: #151515;
	color: var(--text);
	box-shadow: var(--pip-shadow);
	overflow: hidden;
}
.buy-confirm-dialog[open] {
	display: flex;
	flex-direction: column;
}
.buy-confirm-dialog::backdrop {
	background: var(--modal-backdrop);
	touch-action: none;
}
.buy-confirm-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 8px 12px;
	background: #1a1a1a;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.buy-confirm-header h2 {
	font-size: 14px;
	color: var(--white);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.buy-confirm-header-actions {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	flex: none;
}
.buy-confirm-summary {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 8px 12px;
	background: #121212;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.buy-confirm-icon {
	display: grid;
	place-items: center;
	width: 34px;
	height: 34px;
	flex: none;
	background: #1c1c1c;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
}
.buy-confirm-icon img { width: 26px; height: 26px; object-fit: contain; }
.buy-confirm-meta {
	display: flex;
	flex-direction: column;
	min-width: 0;
	gap: 1px;
}
.buy-confirm-meta strong {
	font-size: 13px;
	font-weight: normal;
	color: var(--white);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.buy-confirm-meta span {
	font-size: 11.5px;
	color: var(--accent);
}
.buy-confirm-body {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 12px;
	overflow: auto;
}
.buy-confirm-panel {
	width: 100%;
	margin: 0;
	padding: 8px;
}
.buy-confirm-hint {
	font-size: 11px;
	color: var(--muted);
}
.buy-confirm-footer {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	flex-wrap: wrap;
	gap: 8px;
	padding: 8px 12px;
	background: #1a1a1a;
	border-top: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.buy-confirm-inv-btn {
	margin-right: auto;
}

.settings-panel .session-controls {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px;
}
.settings-panel .session-actions {
	margin-left: 0;
	flex: 1 1 auto;
	min-width: 0;
	max-width: 100%;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px;
}
.settings-panel .session-group { gap: 6px; }
.settings-panel .session-group-divider { display: none; }
.settings-panel .session-actions .game-button {
	min-height: 32px;
	padding: 4px 12px;
	font-size: 12px;
	gap: 6px;
	white-space: nowrap;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	background: #242424;
	color: var(--text);
	box-shadow: none;
	text-shadow: none;
}
.settings-panel .session-actions .game-button :deep(svg) { width: 14px; height: 14px; }
.settings-panel .session-actions .game-button:hover:not(:disabled) {
	background: #303030;
	border-color: var(--muted);
	color: var(--white);
}
.settings-panel .session-actions .enable-button,
.settings-panel .session-actions .resume-button {
	background: #203b23;
	border-color: #3d6d42;
	color: #d8f8db;
}
.settings-panel .session-actions .enable-button:hover:not(:disabled),
.settings-panel .session-actions .resume-button:hover:not(:disabled) {
	background: #2c5430;
	border-color: var(--online);
	color: var(--white);
}
.settings-panel .session-actions .close-screen-button {
	background: #3b2e14;
	border-color: #7d6027;
	color: #ffebc0;
}
.settings-panel .session-actions .close-screen-button:hover:not(:disabled) {
	background: #503e1b;
	border-color: var(--accent);
	color: var(--white);
}
.settings-panel .session-actions .stop-button {
	background: #431c1c;
	border-color: #853838;
	color: #ffd2d2;
}
.settings-panel .session-actions .stop-button:hover:not(:disabled),
.settings-panel .session-actions .confirm-stop-button {
	background: var(--danger);
	border-color: var(--error);
	color: var(--white);
}
.toolbar { display: flex; align-items: stretch; gap: 2px; border-bottom: 1px solid var(--line); margin-bottom: var(--panel-gap); }
.toolbar.with-subnav { margin-bottom: 0; }
.toolbar nav { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); flex: 1 1 0; min-width: 0; gap: 0; }
.nav-tab { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; min-width: 0; padding: 6px 10px; border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; background: transparent; color: var(--muted); font-size: var(--nav-size); line-height: 1.2; }
.nav-tab :deep(svg) { width: 15px; height: 15px; flex: none; }
.nav-tab span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav-tab:hover:not(:disabled):not(.active) { color: var(--white); background: var(--market-hover); }
.nav-tab.active { color: var(--accent); border-bottom-color: var(--accent); }
.subnav-bar { padding: 4px 0 6px; border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent); }
.subnav-bar nav { display: flex; align-items: center; gap: 4px; width: 100%; }
.subnav-tab { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 28px; min-width: 0; padding: 3px 10px; border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent; color: var(--muted); font-size: var(--nav-size); line-height: 1.2; }
.subnav-tab :deep(svg) { width: 14px; height: 14px; flex: none; }
.subnav-tab span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.subnav-tab:hover:not(:disabled):not(.active) { color: var(--white); background: var(--market-hover); }
.subnav-tab.active { background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--accent); }
.world-page:has(.mobile-menu-trigger) > .toolbar { flex: none; margin-bottom: var(--gap-xs); }
.landscape-control .world-page {
	padding-block: 2px;
	padding-inline: max(var(--gap-xs), env(safe-area-inset-left)) max(var(--gap-xs), env(safe-area-inset-right));
}
.landscape-control .toolbar { margin-bottom: 2px; }
.landscape-control .toolbar nav { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); flex: 1 1 0; min-width: 0; }
.landscape-control .nav-tab { flex-direction: row; gap: 5px; min-height: var(--landscape-nav-height); padding: 2px 6px; font-size: var(--nav-size); }
.landscape-control .nav-tab span { white-space: nowrap; }
.landscape-control :deep(.player-hud) { padding-block: 2px; }
.landscape-immersive .toolbar { display: none; }
.immersive-bar {
	position: absolute;
	z-index: 6;
	top: 10px;
	right: max(46px, calc(env(safe-area-inset-right) + 46px));
	display: inline-flex;
	align-items: center;
	gap: 4px;
	padding: 2px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	background: #141414cc;
	backdrop-filter: blur(4px);
}
.immersive-btn {
	position: relative;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 30px;
	height: 28px;
	padding: 0;
	border: 0;
	border-radius: 3px;
	background: transparent;
	color: var(--text);
}
.immersive-btn :deep(svg) { width: 15px; height: 15px; }
.immersive-btn:hover { background: var(--market-hover); color: var(--white); }
.compact-session:not(:popover-open) { display: none; }
.compact-session:popover-open {
	inset: calc(var(--touch) + 2 * var(--gap-sm)) var(--gap-sm) auto auto;
	margin: 0;
	padding: 0;
	width: min(320px, calc(100vw - 2 * var(--gap-sm)));
	max-height: calc(100dvh - var(--touch) - 3 * var(--gap-sm));
	border: 1px solid var(--line);
	border-radius: var(--radius-sm);
	background: #151515;
	display: flex;
	flex-direction: column;
	align-items: stretch;
	gap: 0;
	box-shadow: var(--pip-shadow);
}
.compact-session .brand, .compact-session .top-hotbar, .compact-session .top-connections, .compact-session .session-actions { display: none; }
.compact-session .top-stats { order: 1; margin-left: 0; margin-right: 0; padding: 8px 12px; border-left: 0; border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent); justify-content: space-between; }
.compact-session .app-menu { order: 2; display: flex; flex-direction: column; }
#mobile-game-settings { order: 3; padding: 8px 10px; border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent); }
#mobile-game-settings:empty { display: none; }
.workspace { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--panel-gap); align-items: start; }
.workspace.with-sidebar { grid-template-columns: minmax(0, 1fr) var(--sidebar-width); }
.workspace.board-workspace { max-width: 520px; margin-inline: auto; gap: 10px 14px; }
.workspace.board-workspace.with-sidebar { max-width: calc(520px + var(--sidebar-width) + 14px); }
.world-page .main-view { min-height: 0; }
.main-view, .side-view { min-width: 0; display: flex; flex-direction: column; gap: var(--panel-gap); }
.board-workspace .main-view { gap: 8px; }
.side-view .dark-panel { padding: var(--gap-sm); }

/* Flat Obsidian Inventory Buttons */
.inv-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-height: 30px;
	padding: 4px 10px;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 3px;
	background: #242424;
	color: var(--text);
	font-size: 12px;
	white-space: nowrap;
}
.inv-btn :deep(svg) { width: 14px; height: 14px; flex: none; }
.inv-btn:hover:not(:disabled) { background: #303030; border-color: var(--muted); color: var(--white); }
.inv-btn-sm { min-height: 24px; padding: 2px 8px; font-size: 11px; }
.inv-btn-positive { background: #203b23; border-color: #3d6d42; color: #d8f8db; }
.inv-btn-positive:hover:not(:disabled) { background: #2c5430; border-color: var(--online); color: var(--white); }
.inv-btn-accent { background: #2d2b18; border-color: var(--accent-dim); color: var(--accent); }
.inv-btn-accent:hover:not(:disabled) { background: #3d3a1e; border-color: var(--accent); color: var(--white); }
.inv-btn-danger { background: #3a1a1a; border-color: #7c3535; color: #ffc8c8; }
.inv-btn-danger:hover:not(:disabled) { background: #5a2020; border-color: var(--error); color: var(--white); }
.inv-btn-icon { width: 28px; min-height: 28px; padding: 0; background: transparent; border-color: transparent; color: var(--muted); }
.inv-btn-icon:hover:not(:disabled) { background: var(--market-hover); border-color: transparent; color: var(--white); }

.board-workspace .view-actions { gap: 8px; min-height: 30px; }
.board-workspace .view-actions h1 { font-size: 17px; color: var(--white); letter-spacing: .01em; }

/* Slim Fixed-Height Status Strip */
.feedback-slot { position: relative; min-height: 32px; display: flex; align-items: center; }
.feedback-slot.auto-collapse:not(:has(.visible)) { display: none; }
.interaction-feedback {
	display: none;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px;
	width: 100%;
	min-height: 32px;
	padding: 3px 10px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 55%, var(--line));
	border-radius: 3px;
	background: #171717;
	color: var(--accent);
	font-size: 11.5px;
	line-height: 1.25;
}
.feedback-actions {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	flex: none;
	flex-wrap: wrap;
}
.interaction-feedback.visible { display: flex; }
.interaction-feedback.ready {
	color: var(--online);
	border-color: color-mix(in srgb, var(--online) 40%, var(--line));
}
.interaction-feedback.is-error {
	color: var(--error);
	border-color: color-mix(in srgb, var(--error) 45%, var(--line));
}
.feedback-text { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
.feedback-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: currentColor;
	flex: none;
}

/* Segmented Click-Mode Bar */
.interaction-bar {
	display: flex;
	align-items: stretch;
	gap: 2px;
	padding: 2px;
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	border-radius: 3px;
}
.mode-btn {
	flex: 1 1 auto;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 4px;
	min-height: 30px;
	min-width: 0;
	padding: 4px 6px;
	border: 1px solid transparent;
	border-radius: 2px;
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	line-height: 1.15;
	white-space: nowrap;
}
.mode-btn :deep(svg) { width: 13px; height: 13px; flex: none; }
.mode-btn span { overflow: hidden; text-overflow: ellipsis; }
.mode-btn:hover:not(:disabled):not(.active) { background: var(--market-hover); color: var(--white); }
.mode-btn.active {
	background: color-mix(in srgb, var(--accent) 13%, #1e1e1e);
	border-color: color-mix(in srgb, var(--accent-dim) 70%, transparent);
	color: var(--accent);
}
.compact-button { min-height: 34px; padding: var(--gap-xs) var(--gap-sm); font-size: 13px; }

/* Dark Obsidian Minecraft Board */
.board-panel {
	--board: transparent;
	--slot-bg: #272727;
	--slot-hover: #363636;
	--slot-shadow: inset 1px 1px #141414, inset -1px -1px #363636;
	--slot-label: #7a7a7a;
	--slot-radius: 2px;
	--equipped-bg: #1c3a42;
	--equipped-border: #7ce2f5;
	--equipped-ring: inset 0 0 0 2px var(--equipped-border);
	width: 100%;
	max-width: 520px;
	align-self: center;
	background: #1a1a1a;
	color: var(--text);
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	padding: 12px;
	box-shadow: inset 0 1px 0 rgb(255 255 255 / 4%), 0 4px 16px rgb(0 0 0 / 35%);
}
.board-panel :deep(.empty-icon) { filter: invert(.72); opacity: .38; }
.inventory-panel { padding: 6px; }
.inventory-panel.inventory-closed { filter: saturate(.45); }
.inventory-panel.inventory-closed > * { opacity: .55; }
.container-panel h2, .inventory-panel h2 {
	margin-bottom: 6px;
	font-size: 11px;
	letter-spacing: .04em;
	text-transform: uppercase;
	color: var(--muted);
}
.inventory-label { margin-top: 10px; }
.inventory-slots { margin: 4px calc(100% * 8 / 176) 8px; }
.inventory-slots :deep(.slots) { gap: 2px; }
.hotbar-row { margin-top: 8px; }
.menu-buttons { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.board-help { color: var(--muted); font-size: 11px; line-height: 1.4; max-width: 520px; }

/* Floating Cursor Strip */
.cursor-strip {
	position: absolute;
	pointer-events: auto;
	z-index: var(--status-layer);
	right: var(--gap-sm);
	bottom: var(--gap-sm);
	max-width: min(var(--status-width), calc(100vw - 2 * var(--gap-sm)));
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 6px 10px;
	border: 1px solid var(--accent-dim);
	border-radius: 4px;
	background: #151515;
	box-shadow: var(--pip-shadow);
	font-size: 12px;
	flex-wrap: wrap;
}
.cursor-strip img { width: 26px; height: 26px; }
.cursor-strip strong { font-weight: normal; color: var(--white); }

/* Item Inspector Card */
.item-inspector {
	position: sticky;
	top: var(--gap-sm);
	z-index: 1;
	background: #161616;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	overflow: hidden;
}
.inspector-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 8px 10px 8px 12px;
	background: #1b1b1b;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.inspector-header h2 { font-size: 13px; color: var(--white); }
.inspector-body { display: grid; gap: 10px; padding: 12px; }
.selected-item { display: flex; align-items: center; gap: 10px; min-width: 0; }
.selected-slot {
	display: grid;
	place-items: center;
	flex: none;
	width: 44px;
	height: 44px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	background: #242424;
	box-shadow: inset 0 1px 3px rgb(0 0 0 / 45%);
}
.selected-slot img { width: 34px; height: 34px; object-fit: contain; }
.selected-meta { min-width: 0; display: grid; gap: 2px; }
.selected-meta h3 { font-size: 13.5px; color: var(--white); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.selected-meta p { color: var(--muted); font-size: 11.5px; }
.minecraft-tooltip {
	background: var(--tooltip);
	border: 1px solid var(--tooltip-border);
	border-radius: 3px;
	padding: 8px 10px;
	font-size: 12px;
	line-height: 1.4;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	text-shadow: 1px 1px #000;
}
.minecraft-tooltip p:empty { min-height: 10px; }
.inspector-stale {
	padding: 6px 8px;
	border: 1px solid color-mix(in srgb, var(--error) 45%, transparent);
	border-radius: 3px;
	background: #241414;
	color: var(--error);
	font-size: 11.5px;
}
.item-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.item-actions .inv-btn { min-height: 30px; padding: 4px 6px; font-size: 11.5px; }
.drop-confirm {
	padding: 8px 10px;
	border: 1px solid color-mix(in srgb, var(--error) 50%, var(--line));
	border-radius: 3px;
	background: #241515;
	color: #ffd8d8;
	font-size: 11.5px;
	display: grid;
	gap: 8px;
}
.drop-confirm-actions { display: flex; justify-content: flex-end; gap: 6px; }
.hotbar-swap { display: grid; gap: 6px; padding-top: 8px; border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent); }
.hotbar-swap > span { color: var(--muted); font-size: 10.5px; letter-spacing: .04em; text-transform: uppercase; }
.swap-slots {
	display: grid;
	grid-template-columns: repeat(9, minmax(0, 1fr));
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	overflow: hidden;
	background: #101010;
}
.swap-slot-btn {
	min-width: 0;
	min-height: 28px;
	padding: 0;
	border: 0;
	border-left: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	background: transparent;
	color: var(--text);
	font-size: 11px;
	font-variant-numeric: tabular-nums;
}
.swap-slot-btn:first-child { border-left: 0; }
.swap-slot-btn.equipped { background: #1c3a42; color: #a4f0ff; }
.swap-slot-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 18%, #1d1d1d); color: var(--accent); }
.chat-view {
	display: flex;
	flex-direction: column;
	min-width: 0;
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
	overflow: hidden;
}
.chat-view-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	padding: 8px 12px;
	background: #1a1a1a;
	border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.chat-view-title {
	display: flex;
	align-items: baseline;
	flex-wrap: wrap;
	gap: 2px 10px;
	min-width: 0;
}
.chat-view-title h1 {
	font-size: 16px;
	color: var(--white);
	letter-spacing: .01em;
}
.chat-view-meta {
	color: var(--muted);
	font-size: 11px;
	white-space: nowrap;
}
.chat-view-header :deep(.chat-filter-trigger) {
	width: 28px;
	height: 28px;
	min-height: 28px;
}
.chat-page-composer {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 8px 10px;
	background: #181818;
	border-top: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.chat-history-bar {
	display: flex;
	align-items: center;
	gap: 6px;
}
.history-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 32px;
	height: 28px;
	padding: 0;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	background: #202020;
	color: var(--text);
	flex: none;
}
.history-btn :deep(svg) { width: 14px; height: 14px; }
.history-btn:hover:not(:disabled) {
	background: #2c2c2c;
	border-color: var(--muted);
	color: var(--white);
}
.chat-composer-field {
	display: flex;
	align-items: stretch;
	flex: 1;
	min-width: 0;
	background: #0c0c0c;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 3px;
	overflow: hidden;
}
.chat-composer-field:focus-within {
	border-color: var(--accent-dim);
}
.chat-composer-field input {
	flex: 1;
	min-width: 0;
	min-height: 36px;
	padding: 6px 10px;
	border: 0;
	background: transparent;
	color: var(--white);
	font-size: 12px;
	outline: none;
}
.chat-composer-field input::placeholder {
	color: #707070;
}
.chat-composer-send {
	flex: none;
	min-height: 36px;
	padding: 0 16px;
	border: 0;
	border-left: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	background: #2d2b18;
	color: var(--accent);
	font-size: 12.5px;
	white-space: nowrap;
}
.chat-composer-send:hover:not(:disabled) {
	background: #3d3a1e;
	color: var(--white);
}
.chat-composer-send:disabled {
	background: #191919;
	color: var(--muted);
	opacity: .55;
}
.message-bar { display: flex; align-items: center; justify-content: space-between; padding: var(--gap-sm); background: var(--input); border: 1px solid var(--line); margin-bottom: var(--gap-sm); font-size: var(--control-label-size); }
.chat-overlay { position: fixed; z-index: var(--status-layer); right: var(--gap-sm); top: calc(var(--gap-sm) + env(safe-area-inset-top)); max-height: var(--chat-toast-height); overflow: hidden; width: min(var(--chat-overlay-width), calc(100vw - 2 * var(--gap-sm))); display: flex; flex-direction: column; align-items: stretch; gap: var(--gap-xs); pointer-events: none; }
.chat-toast { max-width: 100%; border: 1px solid color-mix(in srgb, var(--line) 80%, transparent); border-radius: 3px; padding: 5px 10px; background: #141414eb; box-shadow: 0 4px 14px rgb(0 0 0 / 45%); color: var(--text); font: var(--chat-overlay-font); text-shadow: var(--count-shadow); overflow-wrap: anywhere; white-space: pre-wrap; animation: chat-arrive .15s ease-out; }
.access-toast-stack {
	position: absolute;
	right: var(--gap-sm);
	top: 88px;
	width: min(292px, calc(100% - 2 * var(--gap-sm)));
	display: flex;
	flex-direction: column;
	align-items: stretch;
	gap: 6px;
	pointer-events: none;
}
.access-toast {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	align-items: center;
	gap: 10px;
	width: 100%;
	padding: 9px 12px;
	border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
	border-radius: 4px;
	background: #141414;
	box-shadow: 0 8px 22px rgb(0 0 0 / 70%);
	color: var(--text);
	text-align: left;
	cursor: pointer;
	pointer-events: auto;
	animation: chat-arrive .15s ease-out;
}
.access-toast:hover {
	border-color: var(--accent-dim);
	background: #1a1a1a;
}
.access-toast-icon {
	display: grid;
	place-items: center;
	width: 26px;
	height: 26px;
	border-radius: 4px;
	background: #1c1c1c;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	color: var(--muted);
	flex: none;
}
.access-toast-icon :deep(svg) { width: 14px; height: 14px; }
.access-toast.is-online .access-toast-icon { color: var(--online); background: color-mix(in srgb, var(--online) 10%, #161616); border-color: color-mix(in srgb, var(--online) 35%, transparent); }
.access-toast.is-watch .access-toast-icon { color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, #161616); border-color: color-mix(in srgb, var(--accent) 35%, transparent); }
.access-toast.is-offline .access-toast-icon { color: var(--error); background: color-mix(in srgb, var(--error) 10%, #161616); border-color: color-mix(in srgb, var(--error) 35%, transparent); }
.access-toast-body {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}
.access-toast-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	min-width: 0;
}
.access-toast-badges {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	flex: none;
}
.access-toast-p2p {
	padding: 1px 5px;
	border-radius: 2px;
	font-size: 9.5px;
	line-height: 1.2;
	letter-spacing: .04em;
	text-transform: uppercase;
	background: color-mix(in srgb, #6fb6ff 14%, #141414);
	border: 1px solid color-mix(in srgb, #6fb6ff 40%, transparent);
	color: #8cc8ff;
	flex: none;
}
.access-toast-role {
	padding: 1px 5px;
	border-radius: 2px;
	font-size: 9.5px;
	line-height: 1.2;
	letter-spacing: .04em;
	text-transform: uppercase;
	background: #202020;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	color: var(--white);
	flex: none;
}
.access-toast-role.guest {
	background: #252212;
	border-color: color-mix(in srgb, var(--accent-dim) 55%, transparent);
	color: var(--accent);
}
.access-toast-action {
	font-weight: normal;
	font-size: 12px;
	line-height: 1.25;
	color: var(--white);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.access-toast.is-online .access-toast-action { color: var(--online); }
.access-toast.is-watch .access-toast-action { color: var(--accent); }
.access-toast.is-offline .access-toast-action { color: var(--error); }
.access-toast-agent {
	font-size: 11px;
	line-height: 1.25;
	color: var(--muted);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
@keyframes chat-arrive { from { opacity: 0; transform: translateY(calc(-1 * var(--gap-sm))); } to { opacity: 1; transform: translateY(0); } }
@media (prefers-reduced-motion: reduce) { .chat-toast { animation: none; } }
.carried-cursor { position: fixed; z-index: var(--tooltip-layer); width: var(--cursor-size); height: var(--cursor-size); pointer-events: none; } .carried-cursor img { width: 100%; height: 100%; } .carried-cursor span { position: absolute; bottom: 0; right: 0; font: var(--font-count); text-shadow: var(--count-shadow); }
.login-screen {
	min-height: var(--app-height, 100dvh);
	display: grid;
	place-items: center;
	padding: max(clamp(16px, 4vw, 32px), env(safe-area-inset-top)) max(clamp(16px, 4vw, 32px), env(safe-area-inset-right)) max(clamp(16px, 4vw, 32px), env(safe-area-inset-bottom)) max(clamp(16px, 4vw, 32px), env(safe-area-inset-left));
	background: #141414;
}
.login-shell {
	width: min(100%, 400px);
	display: flex;
	flex-direction: column;
	gap: 12px;
}
.login-card {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 16px;
	padding: 22px 20px 20px;
	background: #1a1a1a;
	border: 1px solid var(--line);
	border-radius: 4px;
}
.login-brand {
	display: flex;
	align-items: flex-start;
	gap: 13px;
}
.login-emblem {
	position: relative;
	display: grid;
	place-items: center;
	width: 38px;
	height: 38px;
	flex: none;
	margin-top: 2px;
	border-radius: 4px;
	background: #121212;
	border: 1px solid var(--line);
}
.login-emblem-core {
	width: 13px;
	height: 13px;
	border-radius: 1px;
	background: var(--accent);
	transform: rotate(45deg);
}
.login-heading {
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
}
.login-heading h1 {
	font-size: 21px;
	line-height: 1.15;
	letter-spacing: .03em;
	color: var(--white);
}
.login-tagline {
	font-size: 12px;
	line-height: 1.45;
	color: var(--muted);
}
.login-room-pill {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 8px 10px;
	border-radius: 4px;
	background: #0e0e0e;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
}
.login-room-info {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	min-width: 0;
}
.login-room-icon {
	width: 14px;
	height: 14px;
	color: var(--online);
	flex: none;
}
.login-room-label {
	font-size: 11px;
	color: var(--muted);
}
.login-room-code {
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	font-size: 12px;
	color: var(--accent);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.login-room-edit {
	padding: 2px 7px;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 3px;
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	cursor: pointer;
	flex: none;
}
.login-room-edit:hover {
	color: var(--white);
	border-color: #666;
	background: #ffffff0a;
}
.login-guest-note {
	margin: -6px 0 0;
	padding: 7px 10px;
	border-radius: 4px;
	background: #101010;
	border: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
	color: var(--muted);
	font-size: 11px;
	line-height: 1.4;
}
.login-mode-link {
	padding: 0;
	border: 0;
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	text-decoration: underline;
	text-underline-offset: 2px;
	cursor: pointer;
}
.login-mode-link:hover {
	color: var(--accent);
}
.login-role {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 4px;
	padding: 3px;
	background: #0e0e0e;
	border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
	border-radius: 4px;
}
.login-role-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-height: 32px;
	padding: 4px 10px;
	border: 1px solid transparent;
	border-radius: 3px;
	background: transparent;
	color: var(--muted);
	font-size: 12px;
}
.login-role-btn :deep(svg) { width: 14px; height: 14px; }
.login-role-btn:hover { color: var(--white); background: var(--market-hover); }
.login-role-btn.active {
	background: color-mix(in srgb, var(--accent) 13%, #191919);
	border-color: color-mix(in srgb, var(--accent) 38%, transparent);
	color: var(--accent);
}
.login-field {
	display: flex;
	flex-direction: column;
	gap: 6px;
}
.login-label-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.login-label-row label {
	font-size: 12px;
	color: var(--text);
	letter-spacing: .01em;
}
.login-optional {
	font-size: 11px;
	color: var(--muted);
}
.login-help-tip {
	position: relative;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	cursor: help;
}
.login-help-mark {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 16px;
	height: 16px;
	border-radius: 50%;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	background: #141414;
	color: var(--muted);
	font-size: 10.5px;
	font-weight: 600;
	line-height: 1;
}
.login-help-tip:hover .login-help-mark,
.login-help-tip:focus-visible .login-help-mark {
	color: var(--accent);
	border-color: color-mix(in srgb, var(--accent) 55%, transparent);
}
.login-help-bubble {
	position: absolute;
	right: 0;
	bottom: calc(100% + 8px);
	z-index: 20;
	display: flex;
	flex-direction: column;
	gap: 6px;
	width: max-content;
	max-width: 280px;
	padding: 10px 12px;
	border-radius: 5px;
	background: #141414;
	border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
	box-shadow: 0 8px 24px #00000080;
	color: var(--muted);
	font-size: 11px;
	line-height: 1.4;
	text-align: left;
	pointer-events: none;
	opacity: 0;
	transform: translateY(3px);
	transition: opacity .12s ease, transform .12s ease;
}
.login-help-title {
	color: var(--white);
	font-size: 11.5px;
	font-weight: normal;
}
.login-help-item {
	display: block;
}
.login-help-item strong {
	color: var(--text);
	font-weight: normal;
}
.login-help-cmd {
	display: block;
	padding: 5px 8px;
	border-radius: 4px;
	background: #0b0b0b;
	border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	font-size: 11px;
	color: var(--accent);
	white-space: nowrap;
}
.login-help-tip:hover .login-help-bubble,
.login-help-tip:focus-visible .login-help-bubble {
	opacity: 1;
	transform: translateY(0);
}
.login-input-wrap {
	display: flex;
	align-items: center;
	background: #0c0c0c;
	border: 1px solid color-mix(in srgb, var(--line) 90%, transparent);
	border-radius: 4px;
	transition: border-color .12s ease, box-shadow .12s ease;
}
.login-input-wrap:focus-within {
	border-color: var(--accent-dim);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 14%, transparent);
}
.login-input-icon {
	width: 15px;
	height: 15px;
	margin-left: 11px;
	color: var(--muted);
	flex: none;
}
.login-input-wrap input {
	flex: 1;
	min-width: 0;
	min-height: 38px;
	padding: 6px 8px 6px 9px;
	border: 0;
	background: transparent;
	color: var(--white);
	font-size: 13px;
	outline: none;
}
.login-input-wrap input::placeholder { color: #6a6a6a; }
.login-reveal-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 34px;
	height: 34px;
	margin-right: 2px;
	padding: 0;
	border: 0;
	border-radius: 3px;
	background: transparent;
	color: var(--muted);
	flex: none;
}
.login-reveal-btn :deep(svg) { width: 15px; height: 15px; }
.login-reveal-btn:hover { color: var(--white); background: var(--market-hover); }
.login-error {
	padding: 8px 10px;
	border-radius: 4px;
	background: color-mix(in srgb, var(--danger) 18%, #151515);
	border: 1px solid color-mix(in srgb, var(--error) 45%, transparent);
	color: #ffd6d6;
	font-size: 12px;
	line-height: 1.4;
}
.login-submit {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 8px;
	width: 100%;
	min-height: 40px;
	padding: 8px 14px;
	border: 1px solid color-mix(in srgb, var(--accent) 48%, transparent);
	border-radius: 4px;
	background: #2c2a17;
	color: var(--accent);
	font-size: 13px;
	letter-spacing: .01em;
	transition: background .12s ease, border-color .12s ease, color .12s ease;
}
.login-submit :deep(svg) { width: 15px; height: 15px; }
.login-submit:hover:not(:disabled) {
	background: #3a371d;
	border-color: var(--accent);
	color: var(--white);
}
.login-submit:disabled {
	opacity: .6;
}
.login-spinner {
	width: 13px;
	height: 13px;
	border: 2px solid color-mix(in srgb, var(--accent) 30%, transparent);
	border-top-color: var(--accent);
	border-radius: 50%;
	animation: login-spin .7s linear infinite;
}
@keyframes login-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .login-spinner { animation: none; } }
.login-session-meta {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 10px;
	flex-wrap: wrap;
	margin-top: -2px;
	padding-top: 12px;
	border-top: 1px solid color-mix(in srgb, var(--line) 45%, transparent);
	font-size: 11px;
	color: var(--muted);
}
.login-session-meta.has-toggle {
	justify-content: space-between;
}
.login-session-badge {
	position: relative;
	display: inline-flex;
	align-items: center;
	gap: 7px;
}
.login-session-badge.has-tip {
	cursor: help;
}
.login-session-badge.has-tip .login-session-label {
	text-decoration: underline dotted color-mix(in srgb, var(--muted) 65%, transparent);
	text-underline-offset: 3px;
}
.login-session-badge.has-tip:hover .login-session-label,
.login-session-badge.has-tip:focus-visible .login-session-label {
	color: var(--text);
}
.login-session-tip {
	position: absolute;
	left: 50%;
	top: calc(100% + 10px);
	transform: translateX(-50%);
	width: max-content;
	max-width: min(290px, calc(100vw - 48px));
	padding: 8px 11px;
	border: 1px solid color-mix(in srgb, var(--accent-dim) 45%, var(--line));
	border-radius: 4px;
	background: #141414;
	box-shadow: 0 10px 24px rgb(0 0 0 / 70%);
	color: var(--text);
	font-size: 11px;
	line-height: 1.4;
	text-align: center;
	white-space: normal;
	pointer-events: none;
	opacity: 0;
	visibility: hidden;
	z-index: 10;
}
.login-session-badge.has-tip:hover .login-session-tip,
.login-session-badge.has-tip:focus-visible .login-session-tip {
	opacity: 1;
	visibility: visible;
}
.login-session-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--online);
	box-shadow: 0 0 6px color-mix(in srgb, var(--online) 55%, transparent);
	flex: none;
}
.login-session-dot.is-guest {
	background: var(--accent-dim);
	box-shadow: none;
}
.login-footer {
	display: flex;
	align-items: center;
	justify-content: center;
	flex-wrap: wrap;
	gap: 7px;
	font-size: 11px;
	color: color-mix(in srgb, var(--muted) 75%, transparent);
}
.login-footer-sep, .cp-footer-sep { opacity: .5; }

@container (max-width: 940px) {
	.workspace.with-sidebar { grid-template-columns: minmax(0, 1fr) var(--sidebar-narrow); }
}
@container (max-width: 760px) {
	.topbar:has(.enable-button):not(.compact-session) .session-actions:not(.confirming) .game-button { width: 28px; height: 28px; min-height: 28px; padding: 0; gap: 0; }
	.topbar:has(.enable-button):not(.compact-session) .session-actions:not(.confirming) .game-button span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
}
@container (max-width: 680px) {
	.workspace.with-sidebar { grid-template-columns: minmax(0, 1fr); }
	.top-hotbar-icon { display: none; }
	.topbar .status-indicator.running { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	.top-connections {
		flex-direction: column;
		gap: 1px;
		min-width: 24px;
		min-height: 26px;
		padding: 2px 4px;
		margin-left: 4px;
		font-size: 9.5px;
	}
	.top-connections :deep(svg) { width: 11px; height: 11px; }
	.topbar .top-stats { margin-left: 8px; padding-left: 8px; border-left: 1px solid color-mix(in srgb, var(--line) 55%, transparent); }
	.topbar:not(.compact-session) .session-actions:not(.confirming) .game-button { width: 28px; height: 28px; min-height: 28px; padding: 0; gap: 0; }
	.topbar:not(.compact-session) .session-actions:not(.confirming) .game-button span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	.menu-trigger { margin-left: 16px; }
	.topbar:has(.session-actions) .menu-trigger::before { left: -8px; }
	.nav-tab { flex-direction: column; gap: 3px; min-height: 42px; padding: 5px 1px; font-size: 9.5px; line-height: 1.15; text-align: center; }
	.nav-tab span { white-space: normal; overflow-wrap: normal; word-break: normal; max-width: 100%; }
	.nav-tab :deep(svg) { width: 15px; height: 15px; }
	.toolbar:has(.mobile-menu-trigger) .nav-tab { font-size: 8.5px; padding-inline: 0; }
	.mobile-menu-trigger { width: 32px; }
	.subnav-bar nav { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 2px; }
	.subnav-tab { flex-direction: column; gap: 2px; min-height: 38px; padding: 4px 2px; font-size: 9.5px; line-height: 1.15; text-align: center; }
	.subnav-tab span { white-space: normal; overflow-wrap: normal; word-break: normal; max-width: 100%; }
	.subnav-tab :deep(svg) { width: 14px; height: 14px; }
	.board-panel { padding: 8px; }
	.inventory-panel { padding: 4px; }
	.interaction-bar { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
	.mode-btn { flex-direction: column; gap: 2px; min-height: 36px; padding: 4px 2px; font-size: 9.5px; white-space: normal; text-align: center; }
	.mode-btn :deep(svg) { width: 13px; height: 13px; }
	.board-workspace .main-view { gap: 6px; }
	.side-view { display: grid; grid-template-columns: minmax(0, 1fr); }
	.item-inspector { position: static; }
	.board-help { font-size: 10.5px; }
	.item-actions { grid-template-columns: repeat(3, 1fr); }
}
@container (max-width: 440px) {
	.topbar { padding: 4px 0; min-height: 36px; }
	.brand { gap: 5px; }
	.brand-name { font-size: 13px; }
	.topbar .top-stats { margin-left: 6px; padding-left: 6px; gap: 5px; }
	.status-cycle { padding: 0 2px; min-height: 26px; }
	.top-stats :deep(.player-vitals) { flex-direction: column; align-items: flex-start; gap: 1px; font-size: 10px; line-height: 1.1; }
	.top-stats :deep(.vital) { gap: 3px; }
	.top-stats :deep(.vital img) { width: 10px; height: 10px; }
	.top-money { font-size: var(--status-size); }
	.session-actions { gap: 3px; }
	.topbar:not(.compact-session) .session-actions:not(.confirming) .game-button { width: 26px; height: 26px; min-height: 26px; }
	.topbar:not(.compact-session) .session-actions.confirming .game-button { height: 26px; min-height: 26px; padding: 2px 7px; font-size: var(--status-size); }
	.menu-trigger { width: 26px; height: 26px; min-height: 26px; margin-left: 14px; }
	.topbar:has(.session-actions) .menu-trigger::before { left: -7px; }
}
@container (max-width: 400px) {
	.brand-name { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	.topbar .top-stats { margin-left: 0; padding-left: 0; border-left: 0; }
}
@container (max-width: 340px) {
	.topbar .top-stats { margin-right: 4px; gap: 4px; }
	.top-money { font-size: 10px; }
	.session-actions { gap: 2px; }
	.topbar:not(.compact-session) .session-actions:not(.confirming) .game-button { width: 24px; height: 24px; min-height: 24px; }
	.topbar:not(.compact-session) .session-actions.confirming .game-button { height: 24px; min-height: 24px; padding: 2px 5px; font-size: 10px; }
	.menu-trigger { width: 24px; height: 24px; min-height: 24px; margin-left: 10px; }
	.topbar:has(.session-actions) .menu-trigger::before { left: -5px; }
	.nav-tab { font-size: 8px; padding: 4px 0; }
	.subnav-tab { font-size: 8px; padding: 4px 0; }
}
</style>
