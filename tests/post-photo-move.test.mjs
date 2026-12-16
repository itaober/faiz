import assert from 'node:assert/strict';
import test from 'node:test';
import { Editor, Node } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { Markdown } from '@tiptap/markdown';
import { history, redo, undo, undoDepth } from '@tiptap/pm/history';
import { EditorState } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';

import { galleryIndex, markGalleryChange } from '../components/editing/tiptap/gallery-selection.ts';
import { movePhoto } from '../components/editing/tiptap/photo-move.ts';
import { photoDropPosition } from '../components/editing/tiptap/post-photo-drag.ts';
import {
  cssMilliseconds,
  photoScroll,
  reorderOffsets,
  thumbnailDestination,
  thumbnailRowIntent,
  thumbnailScroll,
} from '../components/editing/tiptap/post-photo-preview.ts';
import { MdxBlockBase, parsePostBlock } from '../lib/mdx-block.ts';
import { postGalleryConfig, postImageConfig } from '../lib/post-image-extensions.ts';
import {
  galleryMarkup,
  mdxImagesToMarkdown,
  postImageBlock,
  preparePhotoMarkup,
  singlePhotoMarkup,
} from '../lib/post-images.ts';
import { assertCompilableMdx } from '../lib/server/mdx-validate.ts';

const photos = ['a', 'b', 'c', 'd', 'e'].map(src => ({
  src: `posts/${src}.webp`,
  alt: src,
  caption: `说明 ${src}，保留 "、]、&、} 和 <Tag />`,
}));
const [a, b, c, d, e] = photos;
function editorFor(content) {
  return new Editor({
    element: null,
    content,
    contentType: 'markdown',
    extensions: [
      StarterKit,
      Image.extend(postImageConfig),
      Node.create({
        name: 'imageGallery',
        atom: true,
        group: 'block',
        addAttributes: () => ({ images: { default: [] } }),
        ...postGalleryConfig,
      }),
      MdxBlockBase.extend({ parseMarkdown: parsePostBlock }),
      Markdown,
    ],
  });
}

test('dropping a file near either end of a paragraph, heading or code block preserves the whole block', () => {
  for (const markdown of ['abcdefgh', '# abcdefgh', '```js\nabcdefgh\n```']) {
    for (const hit of [3, 7]) {
      const editor = editorFor(markdown);
      const block = editor.state.doc.firstChild;
      const view = {
        state: editor.state,
        dom: { getBoundingClientRect: () => ({ left: 0, right: 100, top: 0 }) },
        posAtCoords: () => ({ pos: hit }),
      };
      const pos = photoDropPosition(view, { clientX: 50, clientY: 10 });
      assert.equal(pos, hit === 3 ? 0 : block.nodeSize);
      assert.ok(editor.commands.insertContentAt(pos, { type: 'image', attrs: a }));
      assert.equal(editor.state.doc.childCount, 2);
      assert.ok(editor.state.doc.child(hit === 3 ? 1 : 0).eq(block));
      editor.destroy();
    }
  }
});

test('the real Markdown editor preserves adjacent galleries, singles and prose through publish and reopen', async () => {
  const md = [
    singlePhotoMarkup(a),
    galleryMarkup([b, c]),
    galleryMarkup([d, e]),
    '日落之后',
    singlePhotoMarkup(b),
    singlePhotoMarkup(c),
  ].join('\n\n');
  const editor = editorFor(md);
  const stored = preparePhotoMarkup(editor.getMarkdown(), 'edit');
  await assertCompilableMdx(stored);
  const rendered = preparePhotoMarkup(stored, 'legacy');
  assert.equal(rendered, md);
  const reopened = editorFor(rendered);
  assert.deepEqual(reopened.getJSON(), editor.getJSON());
  assert.deepEqual(
    reopened.getJSON().content.map(n => n.type),
    ['image', 'imageGallery', 'imageGallery', 'paragraph', 'image', 'image'],
  );
  assert.equal(reopened.getJSON().content[0].attrs.caption, a.caption);
  assert.deepEqual(reopened.getJSON().content[1].attrs.images, [b, c]);
  assert.ok(mdxImagesToMarkdown(rendered).includes('(posts/e.webp)'));
  editor.destroy();
  reopened.destroy();
});

test('legacy images group once and dynamic components, code and inner markup stay intact', () => {
  const old = '<Image src="posts/a.webp" />\n\n![b](posts/b.webp)';
  const protectedBlocks = [
    `<Columns>\n${old}\n</Columns>`,
    ['```mdx', old, '```'].join('\n'),
    '`![a](posts/a.webp)`',
    '<ImageGallery images={lookup()} />',
    '<Image src="posts/c.webp" {...props} />',
  ];
  const stored = [old, ...protectedBlocks, singlePhotoMarkup(a), singlePhotoMarkup(b)].join('\n\n');
  const read = preparePhotoMarkup(stored, 'legacy');
  for (const block of protectedBlocks) assert.ok(read.includes(block));
  const first = read.split('\n\n')[0];
  assert.deepEqual(postImageBlock('ImageGallery', first).attrs.images, [
    { src: 'posts/a.webp' },
    { src: 'posts/b.webp', alt: 'b' },
  ]);
  assert.equal(preparePhotoMarkup(read, 'legacy'), read);
  for (const block of protectedBlocks.slice(-2))
    assert.equal(
      postImageBlock(block.startsWith('<ImageGallery') ? 'ImageGallery' : 'Image', block),
      null,
    );
});

test('merging, appending, reordering, splitting and moving use one reversible transaction each', () => {
  const editor = editorFor(photos.map(photo => singlePhotoMarkup(photo)).join('\n\n'));
  let state = EditorState.create({ doc: editor.state.doc, plugins: [history()] });
  const layout = () =>
    state.doc.content.content.map(n =>
      n.type.name === 'image' ? n.attrs.alt : n.attrs.images.map(p => p.alt),
    );
  const dispatch = tr => {
    state = state.apply(tr);
  };
  function move(pos, index, target, after) {
    const before = state.doc.toJSON();
    const depth = undoDepth(state);
    dispatch(movePhoto(state, { pos, index, node: state.doc.nodeAt(pos) }, target));
    assert.deepEqual(layout(), after);
    assert.equal(undoDepth(state), depth + 1);
    const done = state.doc.toJSON();
    assert.equal(undo(state, dispatch), true);
    assert.deepEqual(state.doc.toJSON(), before);
    assert.equal(redo(state, dispatch), true);
    assert.deepEqual(state.doc.toJSON(), done);
    state.doc.forEach(node => {
      const items = node.type.name === 'image' ? [node.attrs] : node.attrs.images;
      for (const item of items)
        assert.equal(item.caption, photos.find(photo => photo.src === item.src).caption);
    });
  }
  move(1, 0, { kind: 'join', pos: 0 }, [['a', 'b'], 'c', 'd', 'e']);
  move(1, 0, { kind: 'join', pos: 0 }, [['a', 'b', 'c'], 'd', 'e']);
  move(0, 0, { kind: 'join', pos: 0, index: 2 }, [['b', 'c', 'a'], 'd', 'e']);
  move(0, 2, { kind: 'insert', pos: 1 }, [['b', 'c'], 'a', 'd', 'e']);
  move(0, 1, { kind: 'insert', pos: 0 }, ['c', 'b', 'a', 'd', 'e']);
  move(0, 0, { kind: 'insert', pos: 5 }, ['b', 'a', 'd', 'e', 'c']);
  move(0, 0, { kind: 'join', pos: 4 }, ['a', 'd', 'e', ['c', 'b']]);
  const source = { pos: 0, index: 0, node: state.doc.nodeAt(0) };
  for (const target of [
    { kind: 'insert', pos: 1 },
    { kind: 'join', pos: 0 },
    { kind: 'insert', pos: -1 },
    { kind: 'join', pos: 4 },
  ])
    assert.equal(movePhoto(state, source, target), null);
  assert.equal(
    movePhoto(state, { ...source, node: state.doc.nodeAt(1) }, { kind: 'join', pos: 3 }),
    null,
  );
  editor.destroy();
});

test('old literal JSX image paths and gallery captions containing braces stay editable', () => {
  const legacy = '<Image src={`a.webp`} alt="one" />\n\n<Image src="b.webp" />';
  const gallery = '<ImageGallery images={[{"src":"c.webp","caption":"a } b"}]} />';
  const stored = preparePhotoMarkup([legacy, gallery].join('\n\n'), 'legacy');
  const editor = editorFor(stored);
  const nodes = editor.getJSON().content;
  assert.deepEqual(
    nodes.map(n => n.type),
    ['imageGallery', 'imageGallery'],
  );
  assert.equal(nodes[1].attrs.images[0].caption, 'a } b');
  assert.equal(mdxImagesToMarkdown(gallery), '![a } b](c.webp)');
  assert.equal(postImageBlock('Image', '<Image src={lookup()} />'), null);
  editor.destroy();
});

test('the gallery cover and caption follow the dragged photo through reordering, transfer and extraction', () => {
  const editor = editorFor([galleryMarkup([a, b, c]), galleryMarkup([d, e])].join('\n\n'));
  let state = EditorState.create({ doc: editor.state.doc });
  const move = (pos, index, target) => {
    state = state.apply(movePhoto(state, { pos, index, node: state.doc.nodeAt(pos) }, target));
  };
  const last = { node: state.doc.child(0), index: 2 };
  move(0, 2, { kind: 'join', pos: 0, index: 0 });
  let first = state.doc.child(0);
  assert.equal(galleryIndex(first, last), 0);
  assert.equal(first.attrs.images[galleryIndex(first, last)].caption, c.caption);
  assert.equal(
    galleryIndex(first, { node: first, index: 1 }),
    1,
    'a later click takes precedence over the drop',
  );

  const keep = { node: first, index: 2 };
  const dest = { node: state.doc.child(1), index: 0 };
  move(0, 0, { kind: 'join', pos: 1 });
  first = state.doc.child(0);
  const second = state.doc.child(1);
  assert.equal(galleryIndex(first, keep), 1);
  assert.equal(first.attrs.images[1].src, b.src);
  assert.equal(galleryIndex(second, dest), 2);
  assert.equal(second.attrs.images[2].src, c.src);

  move(1, 0, { kind: 'insert', pos: 0 });
  assert.equal(state.doc.child(0).attrs.caption, d.caption);
  const remaining = state.doc.child(2);
  assert.equal(galleryIndex(remaining, { node: second, index: 2 }), 1);
  assert.equal(remaining.attrs.images[1].src, c.src);
  assert.equal(
    galleryIndex(remaining, { node: second, index: 0 }),
    0,
    'show the neighbor if the selected photo was extracted',
  );
  editor.destroy();
});

test('undo restores the photo displayed in each gallery before transferring a thumbnail', () => {
  const editor = editorFor([galleryMarkup([a, b, c]), galleryMarkup([c, d, e])].join('\n\n'));
  let state = EditorState.create({ doc: editor.state.doc, plugins: [history()] });
  const [origin, destination] = state.doc.content.content;
  markGalleryChange(origin, { selected: 2 });
  markGalleryChange(destination, { selected: 1 });
  const dispatch = tr => {
    state = state.apply(tr);
  };
  dispatch(movePhoto(state, { pos: 0, index: 0, node: origin }, { kind: 'join', pos: 1 }));
  const transferred = state.doc.child(1);
  assert.equal(galleryIndex(transferred, { node: destination, index: 1 }), 3);
  assert.equal(undo(state, dispatch), true);
  assert.equal(galleryIndex(state.doc.child(0)), 2);
  assert.equal(galleryIndex(state.doc.child(1), { node: transferred, index: 3 }), 1);
  assert.equal(redo(state, dispatch), true);
  assert.equal(galleryIndex(state.doc.child(1)), 3);
  editor.destroy();
});

test('detaching the React image view creates no image request and keeps the clipboard asset key', () => {
  const editor = editorFor(singlePhotoMarkup(a));
  const photo = editor.state.doc.firstChild;
  const fallback = editor.extensionManager.plugins
    .map(plugin => plugin.props.nodeViews?.image)
    .find(Boolean);
  assert.ok(fallback);
  const ownerDocument = { createElement: tagName => ({ tagName }) };
  assert.deepEqual(fallback(photo, { dom: { ownerDocument } }).dom, { tagName: 'span' });
  const [tag, attrs] = photo.type.spec.toDOM(photo);
  assert.equal(tag, 'img');
  assert.equal(attrs.src, a.src);
  assert.equal(editor.getMarkdown(), singlePhotoMarkup(a));
  editor.destroy();
});

test('dragging the gallery cover moves the original block with its selected photo across prose', () => {
  const editor = editorFor([galleryMarkup([a, b, c]), '正文', singlePhotoMarkup(d)].join('\n\n'));
  let state = EditorState.create({ doc: editor.state.doc, plugins: [history()] });
  const initial = state.doc;
  const group = initial.firstChild;
  const source = { pos: 0, node: group };
  markGalleryChange(group, { selected: 2 });
  const dispatch = tr => {
    state = state.apply(tr);
  };
  assert.equal(movePhoto(state, source, { kind: 'join', pos: initial.content.size - 1 }), null);
  assert.equal(movePhoto(state, source, { kind: 'insert', pos: group.nodeSize }), null);
  dispatch(movePhoto(state, source, { kind: 'insert', pos: initial.content.size }));
  assert.equal(state.doc.lastChild, group);
  assert.equal(galleryIndex(state.doc.lastChild), 2);
  assert.equal(undoDepth(state), 1);
  assert.ok(undo(state, dispatch));
  assert.ok(initial.eq(state.doc));
  assert.ok(redo(state, dispatch));
  const pos = state.doc.content.size - group.nodeSize;
  dispatch(movePhoto(state, { node: group, pos }, { kind: 'insert', pos: 0 }));
  assert.ok(initial.eq(state.doc));
  assert.equal(galleryIndex(state.doc.firstChild), 2);
  editor.destroy();
});

test('sort previews reserve the dragged block height and slide thumbnail neighbors one slot', () => {
  const slots = [
    { element: 'gallery', rect: { top: 0, bottom: 676, left: 0, right: 56 } },
    { element: 'image', rect: { top: 692, bottom: 1081, left: 64, right: 120 } },
    { element: 'text', rect: { top: 1097, bottom: 1127, left: 128, right: 184 } },
  ];
  const offsets = (from, to, horizontal) =>
    Object.fromEntries(reorderOffsets(slots, from, to, horizontal));
  assert.deepEqual(offsets(0, 2, false), {
    gallery: '0px 451px',
    image: '0px -692px',
    text: '0px -692px',
  });
  assert.deepEqual(offsets(2, 0, false), {
    text: '0px -1097px',
    gallery: '0px 46px',
    image: '0px 46px',
  });
  assert.deepEqual(offsets(2, 0, true), {
    text: '-128px 0px',
    gallery: '64px 0px',
    image: '64px 0px',
  });
  assert.deepEqual(offsets(0, 2, true), {
    gallery: '128px 0px',
    image: '-64px 0px',
    text: '-64px 0px',
  });
  assert.deepEqual(offsets(1, 1, false), {});
});

test('small reversals across a thumbnail edge keep the current slot', () => {
  const thumbs = [0, 64, 128].map(left => ({ left, right: left + 56 }));
  let held = 0;
  for (const x of [70, 64, 62, 65]) {
    held = thumbnailDestination(thumbs, 0, x, held);
    assert.equal(held, 1);
  }
  assert.equal(thumbnailDestination(thumbs, 0, 59, held), 0);
});

test('the whole thumbnail gap inserts between its neighbors from either direction', () => {
  const thumbs = [0, 64, 128].map(left => ({ left, right: left + 56 }));
  for (const x of [56.1, 60, 63.9]) assert.equal(thumbnailDestination(thumbs, 2, x), 1);
  for (const x of [120.1, 124, 127.9]) assert.equal(thumbnailDestination(thumbs, 0, x), 1);
  assert.equal(thumbnailDestination(thumbs, 2, -4), 0);
  assert.equal(thumbnailDestination(thumbs, 0, 200), 2);
});

test('shallow diagonals and horizontal reversals stay in the row until a clear vertical turn', () => {
  const start = () => thumbnailRowIntent({ x: 0, y: 100 }, { top: 72, bottom: 128 });
  for (const direction of [-1, 1]) {
    const drag = start();
    for (let step = 1; step <= 12; step++)
      assert.ok(drag({ x: direction * 26 * step, y: 100 + direction * 6 * step }));
    assert.ok(drag({ x: direction * 50, y: 100 + direction * 72 }));
    assert.equal(drag({ x: direction * 50, y: 100 + direction * 90 }), false);
    assert.equal(drag({ x: 0, y: 100 + direction * 55 }), false);
    assert.ok(drag({ x: 0, y: 100 + direction * 28 }));

    const turn = start();
    assert.ok(turn({ x: direction * 305, y: 100 }));
    assert.ok(turn({ x: direction * 305, y: 100 + direction * 63 }));
    assert.equal(turn({ x: direction * 305, y: 100 + direction * 65 }), false);
    assert.equal(start()({ x: direction * 140, y: 100 + direction * 70 }), false);
    assert.equal(start()({ x: direction * 500, y: 100 + direction * 96 }), false);
  }
});

function frameClock() {
  let now = 0;
  let pending = null;
  return {
    viewport: {
      performance: { now: () => now },
      requestAnimationFrame(callback) {
        pending = callback;
        return 1;
      },
      cancelAnimationFrame() {
        pending = null;
      },
    },
    scheduled: () => pending !== null,
    tick(time) {
      now = time;
      const callback = pending;
      pending = null;
      callback?.(now);
    },
  };
}

test('holding the strip edge travels equally far at 60, 120 and 144 Hz and stops on release', () => {
  for (const hz of [60, 120, 144]) {
    const clock = frameClock();
    const strip = {
      ownerDocument: { defaultView: clock.viewport },
      clientWidth: 360,
      scrollWidth: 1700,
      scrollLeft: 300,
    };
    const scroll = thumbnailScroll(strip);
    function hold(speed) {
      const start = clock.viewport.performance.now();
      for (let i = 1; i <= hz; i++) {
        scroll(speed);
        clock.tick(start + (1000 * i) / hz);
      }
    }
    hold(480);
    assert.ok(Math.abs(strip.scrollLeft - 780) <= 1);
    hold(-60);
    assert.ok(Math.abs(strip.scrollLeft - 720) <= 1);
    scroll(0);
    assert.equal(clock.scheduled(), false);
  }
});

test('reaching a scroll boundary stops the frames and permits an immediate reversal or cancel', () => {
  const clock = frameClock();
  let position = 9;
  const scroll = photoScroll(clock.viewport, pixels => {
    position = Math.max(0, Math.min(11, position + pixels));
    return position > 0 && position < 11;
  });
  scroll(480);
  clock.tick(10);
  assert.equal(position, 11);
  assert.equal(clock.scheduled(), false);
  scroll(-480);
  clock.tick(17);
  assert.equal(position, 8);
  assert.equal(clock.scheduled(), true);
  scroll(0);
  clock.tick(32);
  assert.equal(position, 8);
  assert.equal(clock.scheduled(), false);
});

test('photo motion keeps the same duration after CSS minification', () => {
  assert.equal(cssMilliseconds('160ms'), 160);
  assert.equal(cssMilliseconds(' .16s '), 160);
  assert.equal(cssMilliseconds('0s'), 0);
});

test('new literal captions and legacy escapes keep their visible text across repeated post saves', () => {
  const old = String.raw`<Image src="a" alt="detail" caption="old\_caption" standalone />`;
  const oldGallery = String.raw`<ImageGallery images={[{"src":"a","alt":"detail","caption":"old\\_caption"},{"src":"b"}]} />`;
  const editor = editorFor([old, oldGallery].join('\n\n'));
  const visible = document => {
    const [single, gallery] = document.content;
    return [single.attrs, gallery.attrs.images[0]].map(photo => [photo.alt, photo.caption]);
  };
  assert.deepEqual(visible(editor.getJSON()), [
    ['detail', 'old_caption'],
    ['detail', 'old_caption'],
  ]);

  const typed = String.raw`a\_b, C:\foo, a\\b`;
  const { doc, tr } = editor.state;
  doc.forEach((node, pos) => {
    const attrs =
      node.type.name === 'image'
        ? { ...node.attrs, caption: typed }
        : {
            images: node.attrs.images.map((item, index) =>
              index ? item : { ...item, caption: typed },
            ),
          };
    tr.setNodeMarkup(pos, undefined, attrs);
  });
  editor.view.dispatch(tr);

  const stored = preparePhotoMarkup(editor.getMarkdown(), 'edit');
  let markdown = stored;
  for (let pass = 0; pass < 3; pass++) {
    const reopened = editorFor(preparePhotoMarkup(markdown, 'legacy'));
    assert.deepEqual(visible(reopened.getJSON()), [
      ['detail', typed],
      ['detail', typed],
    ]);
    markdown = preparePhotoMarkup(reopened.getMarkdown(), 'edit');
    assert.equal(markdown, stored);
    reopened.destroy();
  }
  editor.destroy();
});

test('Markdown images export their already-decoded alt without losing a literal backslash', () => {
  const markdown = String.raw`![a\\_b](x)`;
  const mdx = preparePhotoMarkup(markdown, 'legacy');
  assert.equal(postImageBlock('Image', mdx).attrs.alt, String.raw`a\_b`);
  assert.equal(mdxImagesToMarkdown(mdx), markdown);
});
