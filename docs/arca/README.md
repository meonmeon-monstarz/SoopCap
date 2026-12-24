# 아카라이브 가이드 글

`guide.html` is the source of the SoopCap guide posted on Arca.live (먼진 채널).
`img/` holds the original screenshots used in it.

## Editing it

1. In the post editor, switch to HTML mode (`</>`) and replace everything with `guide.html`.
2. Switch back to the normal view before saving.

## Images

- Arca only shows images uploaded in the same post's editor. Any other `src` becomes `/blocked.png`.
- To add an image: upload it in the editor, open HTML mode, and copy the `src` the editor made. Then delete the loose `<p><img></p>` it inserted.
- The `expires`/`key` part of an image address renews on every view. Old keys left in this file still work.
- Arca links any image that isn't directly inside an `<a>`. Put an `<a>` right around a single `<img>` only, never around a whole card.
- Arca removes `position`, `opacity`, `transform`, `overflow`, `object-fit` and `white-space`. Images always draw above layered HTML, so any overlap has to be in the image file itself.
- Set `width` with `height:auto`. GIFs are turned into videos.
