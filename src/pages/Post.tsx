import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { Post } from "../../shared/types";
import { useLoad } from "../api";
import { Comments } from "../Comments";
import { PostCard } from "../PostCard";
import { ErrorNote, Loading } from "../ui";

export function PostPage() {
  const id = useParams().id!;
  const navigate = useNavigate();
  const { data, error, reload } = useLoad<Post>(`/posts/${id}`);
  const [post, setPost] = useState<Post>();
  useEffect(() => setPost(data), [data]);
  if (!post) return error ? <ErrorNote message={error} retry={reload} /> : <Loading />;
  return (
    <>
      <PostCard post={post} linkToComments={false} onChange={(p) => (p ? setPost(p) : navigate("/", { replace: true }))} />
      {post.photos.length === 0 && (
        <section className="box">
          <h2>Comments</h2>
          <Comments path={`/posts/${id}`} />
        </section>
      )}
    </>
  );
}
