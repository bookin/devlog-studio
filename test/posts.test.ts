import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchPosts, isPrivateAddress, pagePost, plainText, postSource, postsIn } from "../server/ingress/posts.js";

test("a link leads to where the site offers its posts", () => {
  assert.equal(postSource("https://t.me/examplechannel").url, "https://t.me/s/examplechannel");
  assert.equal(postSource("t.me/s/examplechannel").url, "https://t.me/s/examplechannel");
  assert.equal(postSource("https://t.me/examplechannel/42").url, "https://t.me/examplechannel/42?embed=1");
  assert.match(postSource("https://x.com/someone/status/123?s=20").url, /^https:\/\/publish\.twitter\.com\/oembed\?.*status%2F123$/);
  assert.match(postSource("https://bsky.app/profile/someone.example.com").url, /getAuthorFeed.*actor=someone\.example\.com$/);
  assert.match(postSource("https://bsky.app/profile/someone.example.com/post/abc").url, /getPostThread.*abc$/);
  assert.equal(postSource("https://example.com/blog/one").kind, "page");
});

test("a link that can't be read says to paste the text", () => {
  for (const link of ["https://www.threads.net/@someone", "https://www.instagram.com/p/1", "https://m.facebook.com/x", "https://linkedin.com/in/x"]) assert.throws(() => postSource(link), /Paste the text/);
  assert.throws(() => postSource("https://x.com/someone"), /only single posts/);
  assert.throws(() => postSource("https://t.me/+secret"), /Only public Telegram channels/);
  assert.throws(() => postSource("not a link at all"), /isn't a link/);
});

test("private addresses are never loaded", async () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.20.0.1", "169.254.169.254", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:c0a8:101"]) assert.equal(isPrivateAddress(a), true, a);
  for (const a of ["93.184.216.34", "2606:4700::1111", "::ffff:5db8:d822"]) assert.equal(isPrivateAddress(a), false, a);
  for (const link of ["https://127.0.0.1/x", "https://localhost/x", "https://[::1]/x", "https://[::ffff:127.0.0.1]/x", "https://2130706433/"]) await assert.rejects(fetchPosts(link), /private network/, link);
  await assert.rejects(fetchPosts("http://127.0.0.1/x"), /Only https/);
});

test("a redirect to a private address is refused", async (t) => {
  const visited: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL) => { visited.push(String(url)); return new Response(null, { status: 302, headers: { location: "https://127.0.0.1/admin" } }); });
  await assert.rejects(fetchPosts("https://93.184.216.34/post"), /private network/);
  assert.deepEqual(visited, ["https://93.184.216.34/post"]);
});

test("posts keep their text and paragraphs", () => {
  const telegram = `<div class="tgme_widget_message_text js-message_text" dir="auto">First <b>post</b>.<br/><br/>It&#39;s &laquo;old&raquo;</div><div class="tgme_widget_message_text js-message_text" dir="auto">Newer</div>`;
  assert.deepEqual(postsIn("telegram", telegram).posts, ["Newer", "First post.\n\nIt's «old»"]);
  assert.deepEqual(postsIn("x", JSON.stringify({ html: "<blockquote><p lang=\"en\">Hello &amp; bye</p>&mdash; Someone</blockquote>" })).posts, ["Hello & bye"]);
  assert.deepEqual(postsIn("bluesky", JSON.stringify({ feed: [{ post: { record: { text: "Mine" } } }, { post: { record: { text: "Theirs" } }, reason: {} }] })).posts, ["Mine"], "a repost is left out");
  assert.deepEqual(postsIn("bluesky", JSON.stringify({ thread: { post: { record: { text: "One" } } } })).posts, ["One"]);
  assert.equal(plainText("a &#1114112; &#x41; &unknown;"), "a A &unknown;");
  const page = pagePost(`<head><title>Site</title><meta property="og:title" content="A post"></head><nav>Menu</nav><article><script>x()</script><p>${"Word ".repeat(60)}</p></article>`);
  assert.equal(page.title, "A post");
  assert.match(page.posts[0], /^Word Word/);
  assert.deepEqual(pagePost("<main>Please sign in</main>").posts, [], "a page without an article has no post");
});
