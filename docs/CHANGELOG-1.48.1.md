# OrderRestro 1.48.1

Image update + restart. **No database changes and no configuration change.** Update straight from 1.48.0.

- **Web image:** the address the web container uses to reach the backend can now be set at runtime with `BACKEND_URL`. Until now it was fixed to `http://backend:4000` when the image was built, which only worked on platforms that name the backend service `backend`. Leave it unset and nothing changes. Set it (for example `BACKEND_URL=http://my-backend:4000`) on platforms that name services differently, such as CapRover, Cosmos Cloud and Easypanel.
