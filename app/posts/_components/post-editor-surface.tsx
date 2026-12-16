'use client';

import dayjs from 'dayjs';
import { CalendarIcon, Link2Icon, PinIcon, Trash2Icon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import PostTitle from '@/app/_components/post-title';
import { useEditMode } from '@/components/edit-mode-context';
import type { ActionBarTool, EditViewMode } from '@/components/editing/action-bar';
import ConfirmDialog from '@/components/editing/confirm-dialog';
import EditKeyDrawer from '@/components/editing/edit-key-drawer';
import { useDockedActionBar } from '@/components/editing/edit-session';
import { TagPicker } from '@/components/editing/tag-picker';
import TiptapEditor from '@/components/editing/tiptap-editor';
import { uploadStagedEditorImages } from '@/components/editing/upload-staged-editor-images';
import { useContentEditor } from '@/hooks/use-content-editor';
import { isMobileViewport } from '@/hooks/use-is-mobile';
import { usePostEditorOptions } from '@/hooks/use-post-editor-options';
import {
  createPostAction,
  deletePostAction,
  type IPostSaveResult,
  updatePostAction,
} from '@/lib/actions/edit-post';
import type { PostMeta } from '@/lib/data/data';
import { formatTime } from '@/lib/dayjs';
import { markdownTodoListsToMdx, mdxToEditorMarkdown } from '@/lib/mdx-editing';
import { preparePhotoMarkup } from '@/lib/post-images';
import {
  isPostSlug,
  isValidPostSlug,
  MAX_POST_SLUG_LENGTH,
  POST_SLUG_TAKEN_MESSAGE,
  suggestPostSlug,
} from '@/lib/post-slug';
import { unwrapActionResult } from '@/lib/types/action-result';
import { cn } from '@/lib/utils';
import { mergeByKey, type StagedEditorImage } from '@/lib/utils/editor-image';

interface IPostEditorSurfaceProps {
  post?: PostMeta;
  /** Raw MDX body, loaded on demand rather than shipped with every page view. */
  initialContent?: string;
  /** Revision the body came from; sent back on save so a concurrent edit conflicts. */
  revision?: string;
  onExit: () => void;
}

const formatPostDateInput = (value?: string) => {
  if (!value) {
    return formatTime().slice(0, 10);
  }
  return value.slice(0, 10);
};

function getPostAddress(value: string, saved: string | undefined, focused: boolean) {
  const slug = value === saved ? value : value.trim().toLowerCase();
  const valid = isValidPostSlug(slug, saved);
  const pendingHyphen = focused && slug.endsWith('-') && isPostSlug(`${slug}a`);
  if (valid || !slug || pendingHyphen) return { slug, valid };
  const hint = slug === 'new' ? 'This URL is reserved.' : 'Use a–z, 0–9 and single hyphens.';
  return { slug, valid, hint };
}

export default function PostEditorSurface({
  post,
  initialContent,
  revision,
  onExit,
}: IPostEditorSurfaceProps) {
  const router = useRouter();
  const { isSignedIn } = useEditMode();
  const isEdit = !!post;
  const [mode, setMode] = useState<EditViewMode>(() =>
    !isEdit || isMobileViewport() ? 'wysiwyg' : 'preview',
  );
  const {
    settingsOpen,
    setSettingsOpen,
    confirmOpen,
    setConfirmOpen,
    activity,
    isSubmitting,
    updateProcessing,
    isDeleting,
    submit,
    remove,
  } = useContentEditor();
  const [title, setTitle] = useState(post?.title ?? '');
  const [customSlug, setCustomSlug] = useState(post?.slug);
  const [addressFocus, setAddressFocus] = useState<'pointer' | 'keyboard'>();
  const addressHintId = useId();
  const [tags, setTags] = useState(post?.tags ?? []);
  const [pinned, setPinned] = useState(Boolean(post?.pinned));
  const [createdDate, setCreatedDate] = useState(formatPostDateInput(post?.createdTime));
  // Checkboxes (<TodoList>/<CheckboxRoot>) edit as markdown task lists, like pages.
  const [content, setContent] = useState(() =>
    mdxToEditorMarkdown(preparePhotoMarkup(initialContent ?? '', 'legacy')),
  );
  const readContent = useRef(() => content);
  const [hasContent, setHasContent] = useState(() => Boolean(content.trim()));
  const [contentRevision, setContentRevision] = useState(revision);
  const [stagedImages, setStagedImages] = useState<StagedEditorImage[]>([]);
  const uploadedImages = useRef(new Map<string, Blob>());
  const postDateInputRef = useRef<HTMLInputElement>(null);
  const addressRef = useRef<HTMLLabelElement>(null);

  const isPreview = mode === 'preview';
  const options = usePostEditorOptions(isSignedIn, !isPreview, post?.slug);
  const address = customSlug ?? suggestPostSlug(title);
  const {
    slug,
    valid,
    hint: addressHint,
  } = getPostAddress(address, post?.slug, Boolean(addressFocus));
  const isSaveDisabled = activity.busy || !valid || !title.trim() || !hasContent;
  // Pin is editable in preview mode, so the bar must allow saving when it differs
  // from the saved value — otherwise toggling pin has no persistable effect.
  const pinDirty = pinned !== Boolean(post?.pinned);

  const openPostDatePicker = () => {
    const input = postDateInputRef.current;
    if (!input) {
      return;
    }
    input.focus({ preventScroll: true });
    try {
      input.showPicker();
    } catch {
      input.click();
    }
  };

  const changeMarkdown = (markdown: string) => {
    readContent.current = () => markdown;
    setContent(markdown);
    setHasContent(Boolean(markdown.trim()));
  };

  const changeMode = (next: EditViewMode) => {
    setAddressFocus(undefined);
    if (next === 'markdown') changeMarkdown(readContent.current());
    setMode(next);
  };

  const handleSubmit = () => {
    if (isSaveDisabled || activity.isBusy()) return;
    const mdxContent = markdownTodoListsToMdx(preparePhotoMarkup(readContent.current(), 'edit'));
    const loading = isEdit ? 'Saving post…' : 'Publishing post…';
    submit<IPostSaveResult | undefined>({
      loading,
      success: isEdit ? 'Post updated' : 'Post published',
      errorFallback: 'Save failed',
      onSuccess: saved => {
        uploadedImages.current.clear();
        setStagedImages([]);
        setMode('preview');
        // Adopt the revision we just wrote, so saving again without reopening
        // the editor isn't reported as a conflict.
        setContentRevision(saved?.revision);
        if (saved && isPostSlug(saved.post.slug) && saved.post.slug !== post?.slug) {
          const url = `/posts/${saved.post.slug}`;
          if (isEdit) router.replace(url);
          else router.push(url);
        } else {
          router.refresh();
        }
      },
      run: async report => {
        await uploadStagedEditorImages({
          images: stagedImages,
          content: mdxContent,
          uploaded: uploadedImages.current,
          beforeUpload: async () => {
            if (await options.isTakenBeforeUpload(slug)) throw new Error(POST_SLUG_TAKEN_MESSAGE);
          },
          onProgress: (completed, total) => {
            if (completed === total) report(loading);
            else
              report(total === 1 ? 'Uploading photo…' : `Uploading photos… ${completed}/${total}`);
          },
        });

        const payload = {
          title,
          slug,
          tags,
          pinned,
          createdDate,
          content: mdxContent,
        };

        const result =
          isEdit && post
            ? await updatePostAction({
                ...payload,
                originalSlug: post.slug,
                revision: contentRevision,
              })
            : await createPostAction(payload);

        return unwrapActionResult(result, 'Save failed');
      },
    });
  };

  const handleDelete = () => {
    if (!post) {
      return;
    }
    remove({
      loading: 'Deleting...',
      success: 'Post deleted',
      errorFallback: 'Delete failed',
      onSuccess: () => {
        setConfirmOpen(false);
        router.push('/posts');
        router.refresh();
      },
      run: async () => {
        unwrapActionResult(await deletePostAction({ slug: post.slug }), 'Delete failed');
      },
    });
  };

  const editableMeta = (
    <div className="relative flex h-6 w-full min-w-0 items-center gap-1.5 sm:gap-2">
      <div className="flex shrink-0 items-center gap-1">
        <CalendarIcon className="size-3.5 shrink-0" />
        <span className="relative -mx-1 inline-flex items-center">
          <button
            type="button"
            onClick={openPostDatePicker}
            disabled={isSubmitting}
            className="focus-ring hover:text-foreground rounded-sm px-1 transition-colors"
            aria-label="Edit post date"
          >
            {dayjs(createdDate).format('MMM DD, YYYY')}
          </button>
          <input
            ref={postDateInputRef}
            name="post-created-time"
            aria-label="Post date"
            type="date"
            value={createdDate}
            disabled={isSubmitting}
            onChange={event => setCreatedDate(event.target.value)}
            tabIndex={-1}
            className="pointer-events-none absolute inset-0 h-full w-full opacity-0 [color-scheme:light] dark:[color-scheme:dark]"
          />
        </span>
      </div>
      <span>·</span>
      <TagPicker
        value={tags}
        options={options.tags}
        onOpen={options.ensureOptions}
        avoidRef={addressRef}
        onChange={setTags}
        disabled={isSubmitting}
      />
      <span aria-hidden="true" className="hidden sm:inline">
        ·
      </span>
      <label
        ref={addressRef}
        onPointerDown={() => setAddressFocus('pointer')}
        className="flex h-6 min-w-0 flex-1 items-center text-sm max-sm:absolute max-sm:inset-x-0 max-sm:top-full max-sm:mt-1 sm:relative"
      >
        <span className="hidden sm:inline">/posts/</span>
        <Link2Icon className="mr-1 size-3.5 shrink-0 sm:hidden" />
        <input
          name="post-slug"
          aria-label="Post URL"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          inputMode="url"
          spellCheck={false}
          required
          maxLength={MAX_POST_SLUG_LENGTH}
          value={address}
          readOnly={isSubmitting}
          placeholder="short-name"
          title={addressHint ?? `/posts/${slug}`}
          aria-invalid={Boolean(addressHint)}
          aria-describedby={addressHint ? addressHintId : undefined}
          onFocus={() => setAddressFocus(current => current ?? 'keyboard')}
          onChange={event => setCustomSlug(event.target.value)}
          onBlur={() => {
            setAddressFocus(undefined);
            if (customSlug !== undefined) setCustomSlug(slug || post?.slug);
          }}
          className={cn(
            'placeholder:text-muted-foreground/70 min-w-0 flex-1 truncate bg-transparent outline-none transition-colors hover:text-foreground focus:text-foreground focus:text-clip',
            addressFocus === 'keyboard' && 'focus:shadow-[inset_0_-1px_var(--muted-foreground)]',
          )}
        />
        <span
          id={addressHintId}
          role="status"
          className="pointer-events-none max-w-1/2 text-right text-xs leading-3 max-sm:not-empty:pl-2 sm:absolute sm:inset-x-0 sm:top-full sm:mt-1 sm:max-w-none sm:text-left sm:leading-4"
        >
          {addressHint}
        </span>
      </label>
    </div>
  );

  const tools: ActionBarTool[] = [
    {
      icon: PinIcon,
      label: pinned ? 'Unpin' : 'Pin to top',
      active: pinned,
      disabled: isSubmitting,
      activeFill: true,
      onClick: () => setPinned(value => !value),
    },
  ];
  if (isEdit) {
    tools.push({
      icon: Trash2Icon,
      label: 'Delete post',
      disabled: isSubmitting,
      danger: true,
      onClick: () => setConfirmOpen(true),
    });
  }

  useDockedActionBar({
    context: title.trim() || (isEdit ? 'Post' : 'New post'),
    status: isSubmitting ? 'saving' : pinDirty || !isPreview ? 'dirty' : 'idle',
    isSignedIn,
    onSignIn: () => setSettingsOpen(true),
    mode,
    activity,
    onModeChange: changeMode,
    tools,
    onExit,
    onSave: handleSubmit,
    saveLabel: isEdit ? 'Save' : 'Publish',
    saveDisabled: isSaveDisabled,
    dirty: pinDirty,
  });

  return (
    <>
      <PostTitle
        className="[&_h1]:min-w-0 [&_h1]:flex-1"
        title={title || 'Post title'}
        titleNode={
          <input
            name="post-title"
            aria-label="Post title"
            value={title}
            readOnly={isPreview || isSubmitting}
            onChange={event => setTitle(event.target.value)}
            onClick={event => event.stopPropagation()}
            placeholder="Post title"
            className={cn(
              'placeholder:text-muted-foreground w-full min-w-0 bg-transparent font-[inherit] leading-[inherit] tracking-[inherit] text-[inherit] outline-none select-text',
              isPreview && 'cursor-default',
            )}
          />
        }
        {...(isPreview
          ? { createdTime: createdDate, updatedTime: post?.updatedTime, tags }
          : { metaNode: editableMeta })}
      />

      <TiptapEditor
        key={post?.slug ?? 'new-post'}
        value={content}
        onChange={changeMarkdown}
        onDocumentChange={(readMarkdown, present) => {
          readContent.current = readMarkdown;
          setHasContent(present);
        }}
        mode={mode}
        uploadScope="posts"
        uploadEntityId={slug || 'post'}
        placeholder="Start writing… type / for blocks"
        editorClassName="site-prose-editor-content"
        minHeightClassName={hasContent ? 'min-h-0' : 'min-h-40'}
        autoFocus={!isEdit}
        readOnly={isSubmitting}
        onProcessingChange={updateProcessing}
        onImagesStaged={images =>
          setStagedImages(previous => mergeByKey(previous, images, image => image))
        }
      />

      <EditKeyDrawer open={settingsOpen} onOpenChange={setSettingsOpen} />
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Delete post?"
        description="This removes the MDX file and updates the posts index."
        isLoading={isDeleting}
        onConfirm={handleDelete}
      />
    </>
  );
}
