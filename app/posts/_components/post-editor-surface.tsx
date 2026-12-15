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
import TiptapEditor from '@/components/editing/tiptap-editor';
import { uploadStagedEditorImages } from '@/components/editing/upload-staged-editor-images';
import { useContentEditor } from '@/hooks/use-content-editor';
import { isMobileViewport } from '@/hooks/use-is-mobile';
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

const parseTags = (value: string) =>
  value
    .split(',')
    .map(tag => tag.trim())
    .filter(Boolean);

const formatPostDateInput = (value?: string) => {
  if (!value) {
    return formatTime().slice(0, 10);
  }
  return value.slice(0, 10);
};

function getPostAddress(title: string, custom?: string, saved?: string) {
  const value = custom ?? suggestPostSlug(title);
  const slug = value === saved ? value : value.trim().toLowerCase();
  if (isValidPostSlug(slug, saved)) return { value, slug };
  if (!slug) return { value, slug, error: 'Add a short URL.' };
  const error = slug === 'new' ? 'This URL is reserved.' : 'Use a–z, 0–9 and single hyphens.';
  return { value, slug, error };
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
  const [addressFocused, setAddressFocused] = useState(false);
  const addressHintId = useId();
  const [tags, setTags] = useState(post?.tags.join(', ') ?? '');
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

  const { value: address, slug, error: slugError } = getPostAddress(title, customSlug, post?.slug);
  const pendingHyphen = addressFocused && slug.endsWith('-') && isPostSlug(`${slug}a`);
  const addressHint = (title.trim() || address) && !pendingHyphen ? slugError : undefined;
  const isSaveDisabled = activity.busy || Boolean(slugError) || !title.trim() || !hasContent;
  const isPreview = mode === 'preview';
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
    setAddressFocused(false);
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
          onProgress: (completed, total) => {
            if (completed === total) report(loading);
            else
              report(total === 1 ? 'Uploading photo…' : `Uploading photos… ${completed}/${total}`);
          },
        });

        const payload = {
          title,
          slug,
          tags: parseTags(tags),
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

  const tagsWidth = `${Math.min(Math.max(tags.length || 4, 4), 32)}ch`;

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
      <input
        name="post-tags-inline"
        aria-label="Post tags"
        value={tags}
        readOnly={isSubmitting}
        onChange={event => setTags(event.target.value)}
        placeholder="tags"
        style={{ width: tagsWidth }}
        className={cn(
          'focus-ring border-border placeholder:text-muted-foreground/70 h-6 max-w-[24%] min-w-14 truncate rounded-md border bg-transparent px-1.5 py-0.5 text-xs font-medium outline-none transition-colors focus:text-clip sm:max-w-[18rem] sm:px-2',
          tags.trim()
            ? 'text-muted-foreground hover:bg-muted/65 hover:text-foreground focus:text-foreground'
            : 'text-muted-foreground/70 focus:text-foreground',
        )}
      />
      <span aria-hidden="true" className="hidden sm:inline">
        ·
      </span>
      <label className="flex h-6 min-w-0 flex-1 items-center text-sm max-sm:absolute max-sm:inset-x-0 max-sm:top-full max-sm:mt-1 sm:relative">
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
          onFocus={() => setAddressFocused(true)}
          onChange={event => setCustomSlug(event.target.value)}
          onBlur={() => {
            setAddressFocused(false);
            if (customSlug !== undefined) setCustomSlug(slug || post?.slug);
          }}
          className="focus-ring placeholder:text-muted-foreground/70 min-w-0 flex-1 truncate rounded-sm bg-transparent outline-none transition-colors hover:text-foreground focus:text-foreground focus:text-clip"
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
          ? { createdTime: createdDate, updatedTime: post?.updatedTime, tags: parseTags(tags) }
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
