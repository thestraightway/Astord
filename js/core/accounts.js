// Аккаунты на этом устройстве (можно несколько — например, общий планшет на кассе).
import { sha256, uid } from './util.js'

const KEY = 'astord.accounts.v1'
const ACTIVE = 'astord.active.v1'

function read() { try { return JSON.parse(localStorage.getItem(KEY)) || [] } catch (_) { return [] } }
function write(list) { try { localStorage.setItem(KEY, JSON.stringify(list)) } catch (e) { console.error(e) } }

export const Accounts = {
  list() { return read() },
  get(key) { return read().find((a) => a.key === key) || null },
  active() { const k = localStorage.getItem(ACTIVE); return (k && this.get(k)) || null },
  setActive(key) { try { if (key) localStorage.setItem(ACTIVE, key); else localStorage.removeItem(ACTIVE) } catch (_) {} },
  add(acc) {
    const list = read().filter((a) => a.key !== acc.key)
    list.push(Object.assign({ added: Date.now() }, acc))
    write(list)
    return acc
  },
  update(key, patch) {
    const list = read()
    const a = list.find((x) => x.key === key)
    if (!a) return null
    Object.assign(a, patch)
    write(list)
    return a
  },
  remove(key) {
    write(read().filter((a) => a.key !== key))
    if (localStorage.getItem(ACTIVE) === key) this.setActive(null)
  },
  cloudKey(server, userId) {
    const host = String(server).replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '_').toLowerCase().slice(0, 40)
    return 'c_' + host + '_' + userId
  },
  async setPin(key, pin) {
    if (!pin) { this.update(key, { pin: null }); return }
    const salt = uid(10)
    this.update(key, { pin: { salt, hash: await sha256(salt + ':' + pin) } })
  },
  async checkPin(acc, pin) {
    if (!acc || !acc.pin) return true
    return (await sha256(acc.pin.salt + ':' + pin)) === acc.pin.hash
  },
}

// Последний сервер (чтобы не вводить заново)
export const LastServer = {
  get() { try { return localStorage.getItem('astord.server') || '' } catch (_) { return '' } },
  set(v) { try { localStorage.setItem('astord.server', v) } catch (_) {} },
}
